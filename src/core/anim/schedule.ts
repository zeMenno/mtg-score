/**
 * When each moment plays and for how long. The UI asks `schedule` which animations run; it
 * never decides timing itself, so the rules are unit-tested here:
 * - a seat's newer life moment restarts its flip/shake instead of stacking,
 * - a revive cancels the seat's running defeat (and the other way round),
 * - the victory waits until every running defeat has finished,
 * - a moment id never plays twice.
 */
import type { SeatId } from '../game/types';
import type { Moment, Played } from './moments';

export type Scheduled = Played & { start: number; end: number };

/** Durations in ms (defeat 1.5–2 s and a 3 s celebration, from the spec). */
export const DURATION_MS = {
  life: 700,
  commander: 900,
  defeat: 1800,
  revive: 1200,
  turn: 900,
  token: 800,
  victory: 3000,
} as const satisfies Record<Moment['kind'], number>;

export function duration(moment: Moment): number {
  return DURATION_MS[moment.kind];
}

function sameSeat(a: Scheduled, seat: SeatId, kinds: readonly Moment['kind'][]): boolean {
  return kinds.includes(a.kind) && 'seat' in a && a.seat === seat;
}

/** Adds `incoming` to what still runs at `now` (finished ones are dropped). */
export function schedule(
  running: readonly Scheduled[],
  incoming: readonly Played[],
  now: number,
): Scheduled[] {
  let list = running.filter((a) => a.end > now);
  for (const m of incoming) {
    if (list.some((a) => a.id === m.id)) continue;
    if (m.kind === 'defeat' || m.kind === 'revive')
      list = list.filter((a) => !sameSeat(a, m.seat, ['defeat', 'revive']));
    if (m.kind === 'life') list = list.filter((a) => !sameSeat(a, m.seat, ['life']));
    const start =
      m.kind === 'victory'
        ? Math.max(now, ...list.filter((a) => a.kind === 'defeat').map((a) => a.end))
        : now;
    list.push({ ...m, start, end: start + duration(m) });
  }
  return list;
}

/** The time the next scheduled animation ends (to wake up and drop it), or null. */
export function nextEnd(running: readonly Scheduled[]): number | null {
  return running.length === 0 ? null : Math.min(...running.map((a) => a.end));
}

/** Shake distance in px for a life change: none for healing, 2 px → 14 px at 20+ damage. */
export function shakePx(delta: number): number {
  if (delta >= 0) return 0;
  return Math.round(2 + (12 * Math.min(20, -delta)) / 20);
}

/**
 * A vibration pattern (ms) for this device, or null. Only moments that concern the device's own
 * seat vibrate: commander damage, damage, defeat and the turn passing to it.
 */
export function vibration(moment: Moment, ownSeat: SeatId | null): number[] | null {
  if (ownSeat === null) return null;
  switch (moment.kind) {
    case 'commander':
      return moment.seat === ownSeat ? [60, 40, 120] : null;
    case 'life':
      return moment.seat === ownSeat && moment.delta < 0
        ? [Math.min(200, 20 + 8 * -moment.delta)]
        : null;
    case 'defeat':
      return moment.seat === ownSeat ? [200, 80, 200, 80, 400] : null;
    case 'turn':
      return moment.to === ownSeat && !moment.back ? [40, 60, 40] : null;
    default:
      return null;
  }
}
