import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  COMMIT_DELAY_MS,
  addInput,
  dueAt,
  dueSeats,
  pendingFor,
  takeAll,
  takeBatch,
  type LifeChange,
  type PendingBatches,
} from './batch';
import {
  HOLD_STEP,
  HOLD_TIMING,
  SWIPE_STEP_PX,
  WHEEL_DELTA_LINE,
  WHEEL_DELTA_PAGE,
  WHEEL_STEP_PX,
  holdSteps,
  isSwipe,
  swipeSteps,
  toLocal,
  wheelPixels,
  wheelSteps,
} from './gestures';

describe('batching', () => {
  it('accumulates input per seat and remembers the last input time', () => {
    let b: PendingBatches = [];
    b = addInput(b, 2, -1, 100);
    b = addInput(b, 1, 1, 150);
    b = addInput(b, 2, -1, 300);
    expect(b).toEqual([
      { seat: 2, delta: -2, firstAt: 100, lastAt: 300 },
      { seat: 1, delta: 1, firstAt: 150, lastAt: 150 },
    ]);
    expect(pendingFor(b, 1)?.delta).toBe(1);
    expect(pendingFor(b, 3)).toBeUndefined();
  });

  it('a batch is due a short pause after its last input', () => {
    const b = addInput(addInput([], 1, -1, 0), 2, -1, 500);
    expect(dueAt(b, 1)).toBe(COMMIT_DELAY_MS);
    expect(dueAt(b, 3)).toBeNull();
    expect(dueSeats(b, COMMIT_DELAY_MS - 1)).toEqual([]);
    expect(dueSeats(b, COMMIT_DELAY_MS)).toEqual([1]);
    expect(dueSeats(b, COMMIT_DELAY_MS + 500)).toEqual([1, 2]);
    expect(dueSeats(b, 100, 50)).toEqual([1]);
  });

  it('takeBatch returns the change and drops the batch', () => {
    const b = addInput(addInput([], 1, -3, 0), 2, 2, 0);
    expect(takeBatch(b, 1)).toEqual({
      rest: [{ seat: 2, delta: 2, firstAt: 0, lastAt: 0 }],
      change: { seat: 1, delta: -3 },
    });
    expect(takeBatch(b, 3)).toEqual({ rest: b, change: null });
  });

  it('a batch that nets to zero commits nothing', () => {
    const b = addInput(addInput([], 1, 1, 0), 1, -1, 10);
    expect(takeBatch(b, 1)).toEqual({ rest: [], change: null });
    expect(takeAll(b)).toEqual([]);
  });

  it('takeAll returns non-zero changes in touch order', () => {
    const b = addInput(addInput(addInput([], 3, 5, 0), 1, -2, 1), 2, 0, 2);
    expect(takeAll(b)).toEqual([
      { seat: 3, delta: 5 },
      { seat: 1, delta: -2 },
    ]);
  });

  it('property: committing due batches preserves every seat total; one event per burst', () => {
    const tapArb = fc.record({
      seat: fc.integer({ min: 1, max: 4 }),
      delta: fc.constantFrom(-10, -1, 1, 10),
      gap: fc.integer({ min: 0, max: 3000 }),
    });
    fc.assert(
      fc.property(fc.array(tapArb, { maxLength: 80 }), (taps) => {
        let now = 0;
        let pending: PendingBatches = [];
        const committed: LifeChange[] = [];
        const flushDue = () => {
          for (const seat of dueSeats(pending, now)) {
            const { rest, change } = takeBatch(pending, seat);
            pending = rest;
            if (change) committed.push(change);
          }
        };
        for (const tap of taps) {
          now += tap.gap;
          flushDue();
          pending = addInput(pending, tap.seat, tap.delta, now);
        }
        committed.push(...takeAll(pending));

        for (const seat of [1, 2, 3, 4]) {
          const tapped = taps.filter((t) => t.seat === seat).reduce((s, t) => s + t.delta, 0);
          const sum = committed.filter((c) => c.seat === seat).reduce((s, c) => s + c.delta, 0);
          expect(sum).toBe(tapped);
        }
        expect(committed.every((c) => c.delta !== 0)).toBe(true);

        // Bursts: per seat, taps separated by less than the delay belong to one event.
        for (const seat of [1, 2, 3, 4]) {
          let t = 0;
          let last = -Infinity;
          let bursts = 0;
          for (const tap of taps) {
            t += tap.gap;
            if (tap.seat !== seat) continue;
            if (t - last >= COMMIT_DELAY_MS) bursts++;
            last = t;
          }
          expect(committed.filter((c) => c.seat === seat).length).toBeLessThanOrEqual(bursts);
        }
      }),
    );
  });

  it('rapid taps become a single change', () => {
    let pending: PendingBatches = [];
    for (let i = 0; i < 7; i++) pending = addInput(pending, 1, -1, i * 200);
    expect(dueSeats(pending, 6 * 200 + COMMIT_DELAY_MS - 1)).toEqual([]);
    expect(takeAll(pending)).toEqual([{ seat: 1, delta: -7 }]);
  });
});

describe('hold to repeat', () => {
  it('is a tap before the hold delay, then one step per interval', () => {
    const { delay, interval } = HOLD_TIMING;
    expect(HOLD_STEP).toBe(10);
    expect(holdSteps(0)).toBe(0);
    expect(holdSteps(delay - 1)).toBe(0);
    expect(holdSteps(delay)).toBe(1);
    expect(holdSteps(delay + interval - 1)).toBe(1);
    expect(holdSteps(delay + interval)).toBe(2);
    expect(holdSteps(delay + 3 * interval)).toBe(4);
    expect(holdSteps(250, { delay: 100, interval: 50 })).toBe(4);
  });

  it('never decreases as the hold goes on', () => {
    fc.assert(
      fc.property(fc.nat(100_000), fc.nat(10_000), (a, extra) => {
        expect(holdSteps(a + extra)).toBeGreaterThanOrEqual(holdSteps(a));
      }),
    );
  });
});

describe('swipes in a rotated seat', () => {
  it.each([
    // rotation, screen movement, local movement
    [0, [0, -10], { x: 0, y: -10 }],
    [180, [0, -10], { x: 0, y: 10 }],
    [90, [-10, 0], { x: 0, y: 10 }],
    [90, [10, 0], { x: 0, y: -10 }],
    [270, [10, 0], { x: 0, y: 10 }],
    [270, [0, 5], { x: -5, y: 0 }],
  ] as const)('rotation %s: screen %j → local %j', (rotation, [dx, dy], local) => {
    expect(toLocal(dx, dy, rotation)).toEqual(local);
  });

  it('keeps the distance', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -500, max: 500 }),
        fc.integer({ min: -500, max: 500 }),
        fc.integer({ min: -720, max: 720 }),
        (dx, dy, rot) => {
          const l = toLocal(dx, dy, rot);
          expect(Math.hypot(l.x, l.y)).toBeCloseTo(Math.hypot(dx, dy), 6);
        },
      ),
    );
  });

  it('turns local travel into whole life steps (up = gain)', () => {
    expect(SWIPE_STEP_PX).toBeGreaterThan(0);
    expect(swipeSteps(0)).toBe(0);
    expect(swipeSteps(-(SWIPE_STEP_PX - 1))).toBe(0);
    expect(swipeSteps(SWIPE_STEP_PX - 1)).toBe(0);
    expect(swipeSteps(-SWIPE_STEP_PX)).toBe(1);
    expect(swipeSteps(SWIPE_STEP_PX * 3)).toBe(-3);
    expect(swipeSteps(-25, 10)).toBe(2);
  });

  it('detects a swipe after the slop distance', () => {
    expect(isSwipe(3, 4)).toBe(false);
    expect(isSwipe(0, 12)).toBe(true);
    expect(isSwipe(3, 4, 5)).toBe(true);
  });
});

describe('wheel', () => {
  it('normalises delta modes to pixels', () => {
    expect(wheelPixels(3, 0, 800)).toBe(3);
    expect(wheelPixels(3, WHEEL_DELTA_LINE, 800)).toBe(48);
    expect(wheelPixels(1, WHEEL_DELTA_PAGE, 800)).toBe(800);
  });

  it('scrolling up gains life; remainders carry over', () => {
    expect(wheelSteps(0, -WHEEL_STEP_PX)).toEqual({ steps: 1, rest: 0 });
    expect(wheelSteps(0, WHEEL_STEP_PX * 2)).toEqual({ steps: -2, rest: 0 });
    expect(wheelSteps(0, -40)).toEqual({ steps: 0, rest: -40 });
    expect(wheelSteps(-40, -70)).toEqual({ steps: 1, rest: -10 });
    expect(wheelSteps(0, 30, 10)).toEqual({ steps: -3, rest: 0 });
  });

  it('many small deltas add up to the same steps as one big one', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: -60, max: 60 }), { maxLength: 60 }), (deltas) => {
        let rest = 0;
        let steps = 0;
        for (const d of deltas) {
          const r = wheelSteps(rest, d);
          steps += r.steps;
          rest = r.rest;
        }
        const total = deltas.reduce((a, b) => a + b, 0);
        expect(steps * -WHEEL_STEP_PX + rest).toBe(total);
        expect(Math.abs(rest)).toBeLessThan(WHEEL_STEP_PX);
      }),
    );
  });
});
