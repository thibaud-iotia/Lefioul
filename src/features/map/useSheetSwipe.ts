import { useCallback, useRef } from 'react';

export type SwipeDirection = 'up' | 'down';

/** Vertical travel (CSS px) a release needs to count as a swipe. */
export const SWIPE_THRESHOLD = 40;
/** Travel before the gesture picks an axis: below it, a touch is still a tap. */
const AXIS_LOCK = 8;
/** Visual pull applied while dragging up (the sheet is anchored at the bottom: resist). */
const UP_RESISTANCE = 0.3;
const MAX_UP_PULL = 24;

/** Elements marked with this attribute scroll natively when they can (expanded station list). */
export const SHEET_SCROLL_ATTR = 'data-sheet-scroll';

/** Direction of a released vertical drag, or null when it travelled less than the threshold. */
export function swipeDirection(dy: number, threshold = SWIPE_THRESHOLD): SwipeDirection | null {
  if (dy <= -threshold) return 'up';
  if (dy >= threshold) return 'down';
  return null;
}

/**
 * True when a finger moving by `dy` (negative: up) should scroll `el` instead of dragging the sheet:
 * finger up while content remains below, finger down while the list is scrolled.
 */
export function canScroll(el: Element, dy: number): boolean {
  if (dy < 0) return el.scrollTop + el.clientHeight < el.scrollHeight - 1;
  return el.scrollTop > 0;
}

/** Offset shown while dragging: follows the finger down, resists up. */
export function dragOffset(dy: number): number {
  return dy >= 0 ? dy : Math.max(dy * UP_RESISTANCE, -MAX_UP_PULL);
}

type Phase = 'idle' | 'pending' | 'drag' | 'native';

interface Gesture {
  phase: Phase;
  x: number;
  y: number;
  dy: number;
  target: EventTarget | null;
}

/**
 * Vertical swipe on a bottom sheet, for touch (iOS included) and mouse.
 *
 * Why touch events and not pointer events + `touch-action`: Safari iOS ignores `touch-action: pan-x`/`none`,
 * starts its own pan and fires `pointercancel`, so a pointer-based swipe never sees its `pointerup`.
 * A non-passive `touchmove` that calls `preventDefault` stops the native pan on every engine.
 *
 * Returns a callback ref. While dragging, the sheet gets `data-dragging` and a `--sheet-drag` offset (CSS px);
 * no React render happens during the gesture.
 */
export function useSheetSwipe<T extends HTMLElement>(onSwipe: (direction: SwipeDirection) => void) {
  const onSwipeRef = useRef(onSwipe);
  onSwipeRef.current = onSwipe;

  return useCallback((el: T | null) => {
    if (!el) return;
    const g: Gesture = { phase: 'idle', x: 0, y: 0, dy: 0, target: null };

    const paint = (dy: number | null) => {
      if (dy === null) {
        el.removeAttribute('data-dragging');
        el.style.removeProperty('--sheet-drag');
      } else {
        el.setAttribute('data-dragging', '');
        el.style.setProperty('--sheet-drag', `${dragOffset(dy)}px`);
      }
    };

    const start = (x: number, y: number, target: EventTarget | null) => {
      Object.assign(g, { phase: 'pending', x, y, dy: 0, target });
    };

    /** Returns true when the sheet owns the move (caller cancels the native default). */
    const move = (x: number, y: number): boolean => {
      if (g.phase === 'idle' || g.phase === 'native') return false;
      const dx = x - g.x;
      const dy = y - g.y;
      if (g.phase === 'pending') {
        if (Math.abs(dx) < AXIS_LOCK && Math.abs(dy) < AXIS_LOCK) return false;
        const scroller = g.target instanceof Element ? g.target.closest(`[${SHEET_SCROLL_ATTR}]`) : null;
        if (Math.abs(dx) > Math.abs(dy) || (scroller && el.contains(scroller) && canScroll(scroller, dy))) {
          g.phase = 'native';
          return false;
        }
        g.phase = 'drag';
      }
      g.dy = dy;
      paint(dy);
      return true;
    };

    /** Returns true when a drag ended (caller swallows the click that may follow). */
    const end = (): boolean => {
      const dragged = g.phase === 'drag';
      const direction = dragged ? swipeDirection(g.dy) : null;
      g.phase = 'idle';
      paint(null);
      if (direction) onSwipeRef.current(direction);
      return dragged;
    };

    const cancel = () => {
      g.phase = 'idle';
      paint(null);
    };

    /* touch */
    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (e.touches.length !== 1 || !t) return cancel();
      start(t.clientX, t.clientY, e.target);
    };
    const onTouchMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (e.touches.length !== 1 || !t) return cancel();
      if (move(t.clientX, t.clientY) && e.cancelable) e.preventDefault();
    };
    const onTouchEnd = () => {
      if (g.phase !== 'idle') end();
    };

    /* mouse (desktop): pointer events, followed on window once the button is down */
    const onPointerMove = (e: PointerEvent) => {
      if (move(e.clientX, e.clientY)) e.preventDefault();
    };
    const swallowClick = (e: MouseEvent) => {
      e.stopPropagation();
      e.preventDefault();
    };
    const onPointerUp = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      if (end()) {
        // A drag released over a row must not select it.
        window.addEventListener('click', swallowClick, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', swallowClick, { capture: true }), 0);
      }
    };
    const onPointerCancel = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      cancel();
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      start(e.clientX, e.clientY, e.target);
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerCancel);
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd);
    el.addEventListener('touchcancel', cancel);
    el.addEventListener('pointerdown', onPointerDown);

    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', cancel);
      el.removeEventListener('pointerdown', onPointerDown);
      onPointerCancel();
    };
  }, []);
}
