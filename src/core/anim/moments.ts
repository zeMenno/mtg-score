/**
 * Animation moments (docs/SPEC.md → Animations): what an event visibly did, found by comparing
 * the state before and after it. Because it compares states, undo plays naturally in reverse
 * (undoing a knockout is a revive, undoing damage is healing) and every event type — including
 * table actions and reverts — is covered without a case per type.
 */
import type { EliminationCause, GameEvent, SeatId } from '../game/types';
import { parseCmdrKey, type GameState, type SeatState } from '../game/state';

export type Moment =
  /** Life changed: `delta` < 0 is damage, > 0 is healing. */
  | { kind: 'life'; seat: SeatId; delta: number }
  /** Commander damage taken went up (the slash). */
  | { kind: 'commander'; seat: SeatId; from: SeatId; commanderIdx: number; amount: number }
  | { kind: 'defeat'; seat: SeatId; cause: EliminationCause; by: SeatId | null }
  /** Back in the game (undo of a knockout): the defeat played backwards. */
  | { kind: 'revive'; seat: SeatId; cause: EliminationCause }
  /** The turn moved; `back` when it moved back (undo of a pass). */
  | { kind: 'turn'; from: SeatId; to: SeatId; turn: number; extra: boolean; back: boolean }
  | { kind: 'token'; token: 'monarch' | 'initiative'; from: SeatId | null; to: SeatId | null }
  | { kind: 'victory'; winner: SeatId | null; turn: number };

export type MomentKind = Moment['kind'];

/** A moment with the event it came from: `id` is unique, so each one plays once. */
export type Played = Moment & { id: string; eventId: string; seq: number; at: number };

function seatMoments(before: SeatState | undefined, after: SeatState): Moment[] {
  if (before === undefined) return [];
  const moments: Moment[] = [];
  for (const [key, value] of Object.entries(after.commanderDamage)) {
    const amount = value - (before.commanderDamage[key] ?? 0);
    if (amount > 0) {
      const { fromSeat, commanderIdx } = parseCmdrKey(key);
      moments.push({ kind: 'commander', seat: after.id, from: fromSeat, commanderIdx, amount });
    }
  }
  if (after.life !== before.life)
    moments.push({ kind: 'life', seat: after.id, delta: after.life - before.life });
  if (before.out === null && after.out !== null)
    moments.push({ kind: 'defeat', seat: after.id, cause: after.out.cause, by: after.out.by });
  if (before.out !== null && after.out === null)
    moments.push({ kind: 'revive', seat: after.id, cause: before.out.cause });
  return moments;
}

/**
 * The first turn of a game is no handoff (and a host replaces its log when the game starts while
 * guests receive it live), so only passes after it are moments.
 */
function turnMoment(before: GameState, after: GameState): Moment[] {
  if (before.activeSeat === null || after.activeSeat === null || after.turn === before.turn)
    return [];
  const back = after.turn < before.turn;
  return [
    {
      kind: 'turn',
      from: before.activeSeat,
      to: after.activeSeat,
      turn: after.turn,
      extra: !back && before.activeSeat === after.activeSeat,
      back,
    },
  ];
}

function tokenMoments(before: GameState, after: GameState): Moment[] {
  const moments: Moment[] = [];
  for (const token of ['monarch', 'initiative'] as const)
    if (before[token] !== after[token])
      moments.push({ kind: 'token', token, from: before[token], to: after[token] });
  return moments;
}

/** Everything that visibly happened between two states (in a fixed order). */
export function moments(before: GameState, after: GameState): Moment[] {
  if (after.phase !== 'playing' && after.phase !== 'ended') return [];
  const out: Moment[] = [];
  for (const seat of after.seats)
    out.push(
      ...seatMoments(
        before.seats.find((s) => s.id === seat.id),
        seat,
      ),
    );
  out.push(...turnMoment(before, after), ...tokenMoments(before, after));
  if (before.phase === 'playing' && after.phase === 'ended')
    out.push({ kind: 'victory', winner: after.result?.winner ?? null, turn: after.turn });
  return out;
}

/** The moments of one event, tagged with ids for playing each exactly once. */
export function played(before: GameState, after: GameState, event: GameEvent): Played[] {
  return moments(before, after).map((m, i) => ({
    ...m,
    id: `${event.id}:${String(i)}`,
    eventId: event.id,
    seq: event.seq,
    at: event.at,
  }));
}
