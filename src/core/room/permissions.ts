/**
 * Who may change what in a room (docs/SPEC.md → Permissions and "Who changes what").
 *
 * - Own seat (default on phones): a player changes their own life, counters and tax; commander
 *   damage they deal or take; table actions they cast; Monarch/Initiative to or from them; their
 *   own knockout, concede and revive; the turn when it is theirs. Undo/redo is allowed for any
 *   change that involves their seat.
 * - Trusted table: any player device may change anything.
 * - The host may always fix anything; changes it can only make as host are marked `byHost`.
 * - Displays never change the game.
 */
import { chainBase } from '../game/reducer';
import { getSeat, type GameState } from '../game/state';
import { TABLE_ACTOR, type GameEvent, type SeatId } from '../game/types';
import type { PermissionMode, Requester } from './types';

/** The seats a change involves (used for undo rights). */
export function involvedSeats(event: GameEvent): SeatId[] {
  switch (event.type) {
    case 'life/changed':
    case 'counter/changed':
    case 'counter/named':
    case 'player/eliminated':
    case 'player/revived':
    case 'timer/started':
    case 'timer/paused':
      return [event.payload.seat];
    case 'cmdr/damage':
      return [event.payload.target, event.payload.fromSeat];
    case 'table/action':
      return [event.payload.from, ...event.payload.targets];
    case 'token/moved': {
      const p = event.payload;
      if (p.token === 'citysBlessing' || p.token === 'speed') return [p.seat];
      if (p.token === 'dayNight') return [];
      return [p.from, p.to].filter((s): s is SeatId => s !== null);
    }
    case 'turn/passed':
      return [event.payload.from, event.payload.to];
    case 'game/ended':
      return event.payload.winner === undefined ? [] : [event.payload.winner];
    default:
      // Setup events and reverts (handled through their base event).
      return [];
  }
}

/** Whether a player holding `seat` may make this change under own-seat rules. */
export function ownSeatAllows(state: GameState, event: GameEvent, seat: SeatId): boolean {
  switch (event.type) {
    case 'life/changed':
    case 'counter/changed':
    case 'counter/named':
    case 'player/eliminated':
    case 'player/revived':
      return event.payload.seat === seat;
    case 'cmdr/damage':
      return event.payload.target === seat || event.payload.fromSeat === seat;
    case 'table/action':
      return event.payload.from === seat;
    case 'token/moved': {
      const p = event.payload;
      if (p.token === 'dayNight') return true;
      if (p.token === 'citysBlessing' || p.token === 'speed') return p.seat === seat;
      return p.from === seat || p.to === seat;
    }
    case 'turn/passed': {
      const { from, to } = event.payload;
      if (from === seat) return true;
      // When the active player is out, the next player takes the turn themselves.
      return to === seat && getSeat(state, from)?.out != null;
    }
    case 'game/ended':
      return event.payload.reason === 'lastStanding' && event.payload.winner === seat;
    case 'event/reverted': {
      if (state.entries[event.payload.eventId] === undefined) return false;
      const base = chainBase(state.entries, event.payload.eventId).entry.event;
      return involvedSeats(base).includes(seat);
    }
    default:
      return false;
  }
}

/** The actor a device must use: its seat, or the table for a host without a seat. */
export function actorFor(requester: Requester): SeatId | typeof TABLE_ACTOR | null {
  if (requester.seat !== null) return requester.seat;
  return requester.isHost ? TABLE_ACTOR : null;
}

/** Whether the change is allowed without host rights. */
function allowedAsPlayer(
  state: GameState,
  event: GameEvent,
  requester: Requester,
  mode: PermissionMode,
) {
  if (requester.role !== 'player' || requester.seat === null) return false;
  if (getSeat(state, requester.seat) === undefined) return false;
  return mode === 'trusted' || ownSeatAllows(state, event, requester.seat);
}

export type PermissionResult = { allowed: false } | { allowed: true; byHost: boolean };

/**
 * Checks a change a device asked for. The actor must be the device's own seat (no acting in
 * someone else's name). `byHost` is true when only host rights allow it.
 */
export function checkPermission(
  state: GameState,
  event: GameEvent,
  requester: Requester,
  mode: PermissionMode,
): PermissionResult {
  const actor = actorFor(requester);
  if (actor === null || event.actor !== actor) return { allowed: false };
  if (allowedAsPlayer(state, event, requester, mode)) return { allowed: true, byHost: false };
  return requester.isHost ? { allowed: true, byHost: true } : { allowed: false };
}
