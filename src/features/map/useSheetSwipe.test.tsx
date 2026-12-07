import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { mouseDrag, pointer, swipe, touch } from '../../test/gestures';
import { canScroll, dragOffset, SHEET_SCROLL_ATTR, SWIPE_THRESHOLD, swipeDirection, useSheetSwipe, type SwipeDirection } from './useSheetSwipe';

describe('swipeDirection', () => {
  it('needs the threshold in either direction', () => {
    expect(swipeDirection(-SWIPE_THRESHOLD)).toBe('up');
    expect(swipeDirection(SWIPE_THRESHOLD)).toBe('down');
    expect(swipeDirection(-SWIPE_THRESHOLD + 1)).toBeNull();
    expect(swipeDirection(SWIPE_THRESHOLD - 1)).toBeNull();
    expect(swipeDirection(0)).toBeNull();
  });
});

describe('dragOffset', () => {
  it('follows the finger down and resists up, capped', () => {
    expect(dragOffset(80)).toBe(80);
    expect(dragOffset(-30)).toBeCloseTo(-9);
    expect(dragOffset(-500)).toBe(-24);
  });
});

describe('canScroll', () => {
  const scroller = (scrollTop: number, clientHeight = 200, scrollHeight = 600) =>
    ({ scrollTop, clientHeight, scrollHeight }) as unknown as Element;

  it('finger up scrolls while content remains below', () => {
    expect(canScroll(scroller(0), -10)).toBe(true);
    expect(canScroll(scroller(400), -10)).toBe(false);
  });
  it('finger down scrolls only when the list is scrolled', () => {
    expect(canScroll(scroller(0), 10)).toBe(false);
    expect(canScroll(scroller(50), 10)).toBe(true);
  });
  it('a list that fits never scrolls', () => {
    expect(canScroll(scroller(0, 200, 200), -10)).toBe(false);
  });
});

function Sheet({ onSwipe, scrollTop = 0 }: { onSwipe: (d: SwipeDirection) => void; scrollTop?: number }) {
  const ref = useSheetSwipe<HTMLElement>(onSwipe);
  return (
    <section ref={ref} data-testid="sheet">
      <button type="button" onClick={() => onSwipe('click' as SwipeDirection)}>
        row
      </button>
      <div
        data-testid="scroller"
        {...{ [SHEET_SCROLL_ATTR]: '' }}
        ref={(el) => {
          if (!el) return;
          Object.defineProperties(el, {
            scrollTop: { value: scrollTop, configurable: true },
            clientHeight: { value: 200, configurable: true },
            scrollHeight: { value: 600, configurable: true },
          });
        }}
      >
        <span data-testid="scroll-item">item</span>
      </div>
    </section>
  );
}

function setup(scrollTop?: number) {
  const onSwipe = vi.fn();
  const view = render(<Sheet onSwipe={onSwipe} scrollTop={scrollTop} />);
  return { onSwipe, sheet: screen.getByTestId('sheet'), ...view };
}

describe('useSheetSwipe · touch', () => {
  it('swipe up fires "up" and cancels the native pan (iOS ignores touch-action)', () => {
    const { onSwipe, sheet } = setup();
    const moves = swipe(sheet, 500, 400);
    expect(onSwipe).toHaveBeenCalledExactlyOnceWith('up');
    // Every move past the axis lock is cancelled: without it Safari scrolls and fires pointercancel.
    expect(moves.slice(1).every((e) => e.defaultPrevented)).toBe(true);
  });

  it('swipe down fires "down"', () => {
    const { onSwipe, sheet } = setup();
    swipe(sheet, 400, 500);
    expect(onSwipe).toHaveBeenCalledExactlyOnceWith('down');
  });

  it('a gesture starting on a child (row, button) still swipes', () => {
    const { onSwipe } = setup();
    swipe(screen.getByRole('button', { name: 'row' }), 500, 420);
    expect(onSwipe).toHaveBeenCalledExactlyOnceWith('up');
  });

  it('a short drag is not a swipe', () => {
    const { onSwipe, sheet } = setup();
    swipe(sheet, 500, 500 - SWIPE_THRESHOLD + 5);
    expect(onSwipe).not.toHaveBeenCalled();
  });

  it('a tap leaves the touch alone (the click goes through)', () => {
    const { onSwipe, sheet } = setup();
    touch.start(sheet, { x: 100, y: 500 });
    const move = touch.move(sheet, { x: 102, y: 497 });
    touch.end(sheet, { x: 102, y: 497 });
    expect(move.defaultPrevented).toBe(false);
    expect(onSwipe).not.toHaveBeenCalled();
  });

  it('a horizontal drag is left to the browser', () => {
    const { onSwipe, sheet } = setup();
    touch.start(sheet, { x: 100, y: 500 });
    const moves = [touch.move(sheet, { x: 150, y: 490 }), touch.move(sheet, { x: 200, y: 440 })];
    touch.end(sheet, { x: 200, y: 440 });
    expect(moves.some((e) => e.defaultPrevented)).toBe(false);
    expect(onSwipe).not.toHaveBeenCalled();
  });

  it('a second finger (pinch) cancels the swipe', () => {
    const { onSwipe, sheet } = setup();
    touch.start(sheet, { x: 100, y: 500 });
    touch.move(sheet, { x: 100, y: 480 });
    touch.move(sheet, { x: 100, y: 440 }, { x: 200, y: 300 });
    touch.end(sheet, { x: 100, y: 400 });
    expect(onSwipe).not.toHaveBeenCalled();
  });

  it('touchcancel drops the gesture and the drag offset', () => {
    const { onSwipe, sheet } = setup();
    touch.start(sheet, { x: 100, y: 500 });
    touch.move(sheet, { x: 100, y: 420 });
    expect(sheet).toHaveAttribute('data-dragging');
    touch.cancel(sheet);
    touch.end(sheet, { x: 100, y: 420 });
    expect(onSwipe).not.toHaveBeenCalled();
    expect(sheet).not.toHaveAttribute('data-dragging');
  });

  it('the sheet follows the finger while dragging, then springs back', () => {
    const { sheet } = setup();
    touch.start(sheet, { x: 100, y: 400 });
    touch.move(sheet, { x: 100, y: 460 });
    expect(sheet).toHaveAttribute('data-dragging');
    expect(sheet.style.getPropertyValue('--sheet-drag')).toBe('60px');
    touch.end(sheet, { x: 100, y: 460 });
    expect(sheet).not.toHaveAttribute('data-dragging');
    expect(sheet.style.getPropertyValue('--sheet-drag')).toBe('');
  });

  it('inside a list that can scroll, the list scrolls instead', () => {
    const { onSwipe } = setup(0);
    const moves = swipe(screen.getByTestId('scroll-item'), 500, 400);
    expect(moves.some((e) => e.defaultPrevented)).toBe(false);
    expect(onSwipe).not.toHaveBeenCalled();
  });

  it('pulling down a list scrolled to the top swipes the sheet down', () => {
    const { onSwipe } = setup(0);
    swipe(screen.getByTestId('scroll-item'), 400, 500);
    expect(onSwipe).toHaveBeenCalledExactlyOnceWith('down');
  });

  it('pulling down a scrolled list scrolls it back', () => {
    const { onSwipe } = setup(120);
    const moves = swipe(screen.getByTestId('scroll-item'), 400, 500);
    expect(moves.some((e) => e.defaultPrevented)).toBe(false);
    expect(onSwipe).not.toHaveBeenCalled();
  });

  it('listeners go away with the sheet', () => {
    const { onSwipe, sheet, unmount } = setup();
    unmount();
    swipe(sheet, 500, 400);
    expect(onSwipe).not.toHaveBeenCalled();
  });
});

describe('useSheetSwipe · mouse', () => {
  it('drag up with the mouse fires "up"', () => {
    const { onSwipe, sheet } = setup();
    mouseDrag(sheet, 500, 400);
    expect(onSwipe).toHaveBeenCalledExactlyOnceWith('up');
  });

  it('the click that ends a drag does not reach the row', () => {
    const { onSwipe } = setup();
    const row = screen.getByRole('button', { name: 'row' });
    mouseDrag(row, 500, 400);
    row.click();
    expect(onSwipe).toHaveBeenCalledExactlyOnceWith('up');
  });

  it('a plain click still works', () => {
    const { onSwipe } = setup();
    const row = screen.getByRole('button', { name: 'row' });
    pointer('pointerdown', row, { x: 100, y: 500 });
    pointer('pointerup', window, { x: 100, y: 500 });
    row.click();
    expect(onSwipe).toHaveBeenCalledExactlyOnceWith('click');
  });

  it('touch pointers are left to the touch handlers', () => {
    const { onSwipe, sheet } = setup();
    pointer('pointerdown', sheet, { x: 100, y: 500 }, 'touch');
    pointer('pointermove', window, { x: 100, y: 400 }, 'touch');
    pointer('pointerup', window, { x: 100, y: 400 }, 'touch');
    expect(onSwipe).not.toHaveBeenCalled();
  });
});
