/**
 * Synthetic touch / mouse gestures for jsdom (no Touch constructor there).
 * Each helper returns the dispatched events so tests can check `defaultPrevented`.
 */

interface Point {
  x: number;
  y: number;
}

function touchEvent(type: string, target: Element, points: Point[]): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const touches = points.map((p) => ({ clientX: p.x, clientY: p.y, target }));
  Object.defineProperty(event, 'touches', { value: type === 'touchend' ? [] : touches });
  Object.defineProperty(event, 'changedTouches', { value: touches });
  target.dispatchEvent(event);
  return event;
}

export const touch = {
  start: (target: Element, ...points: Point[]) => touchEvent('touchstart', target, points),
  move: (target: Element, ...points: Point[]) => touchEvent('touchmove', target, points),
  end: (target: Element, point: Point) => touchEvent('touchend', target, [point]),
  cancel: (target: Element) => touchEvent('touchcancel', target, []),
};

/** One-finger vertical swipe from y0 to y1, in steps like a real finger. Returns the touchmove events. */
export function swipe(target: Element, y0: number, y1: number, x = 100): Event[] {
  touch.start(target, { x, y: y0 });
  const moves: Event[] = [];
  const steps = 5;
  for (let i = 1; i <= steps; i++) moves.push(touch.move(target, { x, y: y0 + ((y1 - y0) * i) / steps }));
  touch.end(target, { x, y: y1 });
  return moves;
}

function pointer(type: string, target: EventTarget, p: Point, pointerType = 'mouse'): Event {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y, button: 0 });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  target.dispatchEvent(event);
  return event;
}

/** Mouse drag: pointerdown on the target, then moves and release on window (as the browser does). */
export function mouseDrag(target: Element, y0: number, y1: number, x = 100) {
  pointer('pointerdown', target, { x, y: y0 });
  for (let i = 1; i <= 5; i++) pointer('pointermove', window, { x, y: y0 + ((y1 - y0) * i) / 5 });
  pointer('pointerup', window, { x, y: y1 });
}

export { pointer };
