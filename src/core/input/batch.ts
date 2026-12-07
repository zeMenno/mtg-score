/**
 * Batching rapid life input into one `life/changed` per seat.
 *
 * Every tap, hold step, swipe step or wheel step adds to the seat's pending delta (shown as the
 * "-7" bubble). When no input arrives for `delay` ms the batch is due and becomes one event.
 * A batch that nets to zero produces no event.
 */
import type { SeatId } from '../game/types';

export type PendingDelta = { seat: SeatId; delta: number; firstAt: number; lastAt: number };
/** Pending input per seat, in the order the seats were first touched. */
export type PendingBatches = readonly PendingDelta[];

/** Pause after the last input before a batch is committed. */
export const COMMIT_DELAY_MS = 1200;

export function pendingFor(batches: PendingBatches, seat: SeatId): PendingDelta | undefined {
  return batches.find((b) => b.seat === seat);
}

/** Adds `delta` to the seat's batch (starting one if needed) at time `at`. */
export function addInput(
  batches: PendingBatches,
  seat: SeatId,
  delta: number,
  at: number,
): PendingBatches {
  const current = pendingFor(batches, seat);
  if (current === undefined) return [...batches, { seat, delta, firstAt: at, lastAt: at }];
  return batches.map((b) => (b.seat === seat ? { ...b, delta: b.delta + delta, lastAt: at } : b));
}

/** When the seat's batch becomes due, or null when it has none. */
export function dueAt(
  batches: PendingBatches,
  seat: SeatId,
  delay = COMMIT_DELAY_MS,
): number | null {
  const batch = pendingFor(batches, seat);
  return batch === undefined ? null : batch.lastAt + delay;
}

/** Seats whose batch has waited at least `delay` ms since its last input. */
export function dueSeats(batches: PendingBatches, now: number, delay = COMMIT_DELAY_MS): SeatId[] {
  return batches.filter((b) => now - b.lastAt >= delay).map((b) => b.seat);
}

export type LifeChange = { seat: SeatId; delta: number };

/**
 * Removes the seat's batch and returns the change to commit (null when it netted to zero or
 * there was none).
 */
export function takeBatch(
  batches: PendingBatches,
  seat: SeatId,
): { rest: PendingBatches; change: LifeChange | null } {
  const batch = pendingFor(batches, seat);
  const rest = batches.filter((b) => b.seat !== seat);
  if (batch === undefined || batch.delta === 0) return { rest, change: null };
  return { rest, change: { seat, delta: batch.delta } };
}

/** Removes every batch and returns the non-zero changes in the order the seats were touched. */
export function takeAll(batches: PendingBatches): LifeChange[] {
  return batches.filter((b) => b.delta !== 0).map((b) => ({ seat: b.seat, delta: b.delta }));
}
