/**
 * Life input on a seat: tap − / + for ±1, hold for ±10 repeating, swipe up/down (in the seat's
 * own rotated frame) or scroll the wheel. Every step goes to `onDelta`; batching into one event
 * happens in the store.
 */
import {
  useEffect,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type WheelEvent,
} from 'react';
import {
  HOLD_STEP,
  HOLD_TIMING,
  holdSteps,
  isSwipe,
  swipeSteps,
  toLocal,
  wheelPixels,
  wheelSteps,
} from '../../core/input/gestures';

export type Zone = 'plus' | 'minus';

/** Monotonic time for hold timing (faked by Playwright's clock in e2e tests). */
function now(): number {
  return performance.now();
}

type Gesture = {
  mode: 'press' | 'hold' | 'swipe';
  zone: Zone | null;
  pointerId: number;
  x: number;
  y: number;
  start: number;
  applied: number;
};

export type LifeGestureHandlers = {
  onPointerDown: (e: PointerEvent<HTMLElement>) => void;
  onPointerMove: (e: PointerEvent<HTMLElement>) => void;
  onPointerUp: (e: PointerEvent<HTMLElement>) => void;
  onPointerCancel: (e: PointerEvent<HTMLElement>) => void;
  onWheel: (e: WheelEvent<HTMLElement>) => void;
  onContextMenu: (e: MouseEvent<HTMLElement>) => void;
  /** For the − / + buttons: keyboard activation (Enter/Space) gives ±1. */
  onButtonClick: (zone: Zone) => (e: MouseEvent<HTMLButtonElement>) => void;
  /** Arrow up/down: ±1, Page up/down: ±10 (keyboard users). */
  onButtonKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => void;
};

const sign = (zone: Zone) => (zone === 'plus' ? 1 : -1);

function zoneOf(target: EventTarget): Zone | null {
  const el = target instanceof Element ? target.closest<HTMLElement>('[data-zone]') : null;
  const zone = el?.dataset.zone;
  return zone === 'plus' || zone === 'minus' ? zone : null;
}

export function useLifeGestures(options: {
  rotation: number;
  enabled: boolean;
  onDelta: (delta: number) => void;
}): LifeGestureHandlers {
  const gesture = useRef<Gesture | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wheelRest = useRef(0);
  const latest = useRef(options);

  useEffect(() => {
    latest.current = options;
  });

  const stopTimer = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };

  useEffect(() => stopTimer, []);

  const tick = () => {
    const g = gesture.current;
    if (g?.zone == null) return;
    const elapsed = now() - g.start;
    const steps = holdSteps(elapsed);
    if (steps > g.applied) {
      latest.current.onDelta(sign(g.zone) * HOLD_STEP * (steps - g.applied));
      g.applied = steps;
      g.mode = 'hold';
    }
    const nextAt = HOLD_TIMING.delay + steps * HOLD_TIMING.interval;
    timer.current = setTimeout(tick, Math.max(0, nextAt - elapsed));
  };

  const end = () => {
    stopTimer();
    gesture.current = null;
  };

  return {
    onPointerDown: (e) => {
      if (!latest.current.enabled || e.button !== 0 || gesture.current !== null) return;
      const zone = zoneOf(e.target);
      gesture.current = {
        mode: 'press',
        zone,
        pointerId: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        start: now(),
        applied: 0,
      };
      if (typeof e.currentTarget.setPointerCapture === 'function') {
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Synthetic pointers (tests, some browsers) cannot be captured: fine.
        }
      }
      if (zone !== null) timer.current = setTimeout(tick, HOLD_TIMING.delay);
    },
    onPointerMove: (e) => {
      const g = gesture.current;
      if (g?.pointerId !== e.pointerId || g.mode === 'hold') return;
      const dx = e.clientX - g.x;
      const dy = e.clientY - g.y;
      if (g.mode === 'press') {
        if (!isSwipe(dx, dy)) return;
        stopTimer();
        g.mode = 'swipe';
      }
      const steps = swipeSteps(toLocal(dx, dy, latest.current.rotation).y);
      if (steps !== g.applied) {
        latest.current.onDelta(steps - g.applied);
        g.applied = steps;
      }
    },
    onPointerUp: (e) => {
      const g = gesture.current;
      if (g?.pointerId !== e.pointerId) return;
      if (g.mode === 'press' && g.zone !== null) latest.current.onDelta(sign(g.zone));
      end();
    },
    onPointerCancel: (e) => {
      if (gesture.current?.pointerId === e.pointerId) end();
    },
    onWheel: (e) => {
      if (!latest.current.enabled) return;
      const px = wheelPixels(e.deltaY, e.deltaMode, e.currentTarget.clientHeight || 600);
      const { steps, rest } = wheelSteps(wheelRest.current, px);
      wheelRest.current = rest;
      if (steps !== 0) latest.current.onDelta(steps);
    },
    onContextMenu: (e) => e.preventDefault(),
    onButtonClick: (zone) => (e) => {
      // Pointer taps are handled on pointerup; detail 0 = keyboard or assistive technology.
      if (e.detail === 0 && latest.current.enabled) latest.current.onDelta(sign(zone));
    },
    onButtonKeyDown: (e) => {
      if (!latest.current.enabled) return;
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        latest.current.onDelta(1);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        latest.current.onDelta(-1);
      } else if (e.key === 'PageUp' || e.key === 'PageDown') {
        e.preventDefault();
        latest.current.onDelta((e.key === 'PageUp' ? 1 : -1) * HOLD_STEP);
      }
    },
  };
}
