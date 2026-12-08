/**
 * Builders that turn a user's intent into event drafts against the current state (filling in
 * `from` values and opponent lists). The reducer still validates every draft.
 */
import { customKey, taxKey } from './counters';
import type { EventDraftOf } from './log';
import { getSeat, nextAliveSeat, type GameState } from './state';
import { opponentsOf } from './tableAction';
import {
  MAX_SPEED,
  type Actor,
  type CounterKey,
  type DayNight,
  type EliminationCause,
  type SeatId,
  type SeatToken,
  type TableActionKind,
} from './types';

export function commanderDamageDraft(
  target: SeatId,
  fromSeat: SeatId,
  commanderIdx: number,
  amount: number,
  actor: Actor,
): EventDraftOf<'cmdr/damage'> {
  return { type: 'cmdr/damage', actor, payload: { target, fromSeat, commanderIdx, amount } };
}

export function counterDraft(
  seat: SeatId,
  counter: CounterKey,
  delta: number,
  actor: Actor,
): EventDraftOf<'counter/changed'> {
  return { type: 'counter/changed', actor, payload: { seat, counter, delta } };
}

/** Commander tax: +2 per cast (`casts` may be negative to correct it). */
export function taxDraft(
  seat: SeatId,
  commanderIdx: number,
  casts: number,
  actor: Actor,
): EventDraftOf<'counter/changed'> {
  return counterDraft(seat, taxKey(commanderIdx), casts * 2, actor);
}

export function counterNameDraft(
  seat: SeatId,
  id: string,
  name: string | null,
  actor: Actor,
): EventDraftOf<'counter/named'> {
  return { type: 'counter/named', actor, payload: { seat, counter: customKey(id), name } };
}

/** Moves the Monarch or the Initiative to `to` (null = nobody holds it). */
export function seatTokenDraft(
  state: GameState,
  token: SeatToken,
  to: SeatId | null,
  actor: Actor,
): EventDraftOf<'token/moved'> {
  return { type: 'token/moved', actor, payload: { token, from: state[token], to } };
}

export function dayNightDraft(
  state: GameState,
  to: DayNight,
  actor: Actor,
): EventDraftOf<'token/moved'> {
  return { type: 'token/moved', actor, payload: { token: 'dayNight', from: state.dayNight, to } };
}

/** Day becomes night and night becomes day; the first change makes it day. */
export function toggleDayNightDraft(state: GameState, actor: Actor): EventDraftOf<'token/moved'> {
  return dayNightDraft(state, state.dayNight === 'day' ? 'night' : 'day', actor);
}

export function blessingDraft(
  state: GameState,
  seat: SeatId,
  to: boolean,
  actor: Actor,
): EventDraftOf<'token/moved'> {
  const from = getSeat(state, seat)?.citysBlessing ?? false;
  return { type: 'token/moved', actor, payload: { token: 'citysBlessing', seat, from, to } };
}

/** Sets a seat's speed (clamped to 0–4). */
export function speedDraft(
  state: GameState,
  seat: SeatId,
  to: number,
  actor: Actor,
): EventDraftOf<'token/moved'> {
  const from = getSeat(state, seat)?.speed ?? 0;
  const clamped = Math.max(0, Math.min(MAX_SPEED, to));
  return { type: 'token/moved', actor, payload: { token: 'speed', seat, from, to: clamped } };
}

export function eliminateDraft(
  seat: SeatId,
  cause: EliminationCause,
  by: SeatId | null,
  actor: Actor,
): EventDraftOf<'player/eliminated'> {
  return {
    type: 'player/eliminated',
    actor,
    payload: by === null ? { seat, cause } : { seat, cause, by },
  };
}

export function reviveDraft(seat: SeatId, actor: Actor): EventDraftOf<'player/revived'> {
  return { type: 'player/revived', actor, payload: { seat } };
}

/**
 * A table action by `from`. "Each opponent" and drain target every opponent still in the game;
 * lifelink and group damage use the chosen `targets`.
 */
export function tableActionDraft(
  state: GameState,
  kind: TableActionKind,
  from: SeatId,
  amount: number,
  targets: readonly SeatId[] = [],
  actor: Actor = from,
): EventDraftOf<'table/action'> {
  const chosen =
    kind === 'eachOpponent' || kind === 'drain' ? opponentsOf(state, from) : [...targets];
  return { type: 'table/action', actor, payload: { kind, from, targets: chosen, amount } };
}

/**
 * Ends the active player's turn: the next seat still in the game starts, or with `extra` the same
 * player takes another turn. Null when there is no active seat or nobody to pass to.
 */
export function passTurnDraft(
  state: GameState,
  actor: Actor,
  extra = false,
): EventDraftOf<'turn/passed'> | null {
  const from = state.activeSeat;
  if (from === null) return null;
  const to = extra ? from : nextAliveSeat(state, from);
  if (to === null) return null;
  return {
    type: 'turn/passed',
    actor,
    payload: extra ? { from, to, extra: true } : { from, to },
  };
}
