/**
 * Pure math behind the life gestures: hold-to-repeat, swipes in a rotated seat, wheel steps.
 */

/** Hold timing: the first ±10 after `delay` ms, then another every `interval` ms. */
export type HoldTiming = { delay: number; interval: number };
export const HOLD_TIMING: HoldTiming = { delay: 450, interval: 400 };
/** Life per hold step. */
export const HOLD_STEP = 10;

/** How many ±10 steps a hold of `elapsed` ms has produced (0 = still a tap). */
export function holdSteps(elapsed: number, timing: HoldTiming = HOLD_TIMING): number {
  if (elapsed < timing.delay) return 0;
  return 1 + Math.floor((elapsed - timing.delay) / timing.interval);
}

/** Pointer travel (px) before a press becomes a swipe instead of a tap or hold. */
export const SWIPE_SLOP_PX = 12;
/** Swipe distance (px, in the seat's own frame) per life point. */
export const SWIPE_STEP_PX = 28;

/**
 * Converts a screen-space movement into the frame of a seat rotated `rotation` degrees clockwise
 * (CSS `rotate()`), so "up" always means up for the player reading that seat.
 */
export function toLocal(dx: number, dy: number, rotation: number): { x: number; y: number } {
  const rad = (rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return { x: clean(dx * cos + dy * sin), y: clean(-dx * sin + dy * cos) };
}

/** Rounds away floating-point noise (cos 90° ≈ 6e-17). */
function clean(value: number): number {
  const rounded = Math.round(value * 1e9) / 1e9;
  return rounded === 0 ? 0 : rounded;
}

/** True once a press has moved far enough to count as a swipe. */
export function isSwipe(dx: number, dy: number, slop = SWIPE_SLOP_PX): boolean {
  return Math.hypot(dx, dy) >= slop;
}

/**
 * Life steps for a swipe that has travelled `localDy` px in the seat's frame: up (negative y)
 * gains life, down loses it. Whole steps only, rounded towards zero.
 */
export function swipeSteps(localDy: number, step = SWIPE_STEP_PX): number {
  const steps = Math.trunc(-localDy / step);
  return steps === 0 ? 0 : steps;
}

/** Wheel distance (px) per life point. */
export const WHEEL_STEP_PX = 100;
/** `WheelEvent.deltaMode` values. */
export const WHEEL_DELTA_LINE = 1;
export const WHEEL_DELTA_PAGE = 2;

/** Normalises a wheel delta to pixels (lines ≈ 16 px, pages = `pageSize`). */
export function wheelPixels(deltaY: number, deltaMode: number, pageSize: number): number {
  if (deltaMode === WHEEL_DELTA_LINE) return deltaY * 16;
  if (deltaMode === WHEEL_DELTA_PAGE) return deltaY * pageSize;
  return deltaY;
}

/**
 * Accumulates wheel movement: returns whole life steps (scrolling up gains life) and the
 * remainder to carry into the next wheel event. Trackpads send many tiny deltas; mouse wheels
 * send ±100 per notch.
 */
export function wheelSteps(
  carried: number,
  deltaPx: number,
  step = WHEEL_STEP_PX,
): { steps: number; rest: number } {
  const total = carried + deltaPx;
  const whole = Math.trunc(total / step);
  return { steps: whole === 0 ? 0 : -whole, rest: total - whole * step };
}
