/**
 * Undo/redo on top of `event/reverted`.
 *
 * - Undo reverts the newest event whose effect is still applied and that is not itself a revert.
 *   Pressing it repeatedly walks back to the state right after `game/started`.
 * - Reverting any remembered event from the history is allowed when its effect is applied and the
 *   game phase permits it; reverting a revert is a redo.
 */
import type { EventDraftOf } from './log';
import { checkEvent } from './reducer';
import { isEntryActive, type GameState, type LogEntry } from './state';
import type { Actor, GameEvent } from './types';

function revertProbe(state: GameState, eventId: string): GameEvent {
  return {
    id: '',
    seq: state.seq + 1,
    turn: state.turn,
    actor: 'table',
    at: 0,
    type: 'event/reverted',
    payload: { eventId },
  };
}

/** True when an `event/reverted` for `eventId` would be accepted now. */
export function canRevert(state: GameState, eventId: string): boolean {
  return checkEvent(state, revertProbe(state, eventId)) === null;
}

/** Remembered events, newest first. */
export function entriesNewestFirst(state: GameState): LogEntry[] {
  return Object.values(state.entries).sort((a, b) => b.event.seq - a.event.seq);
}

/** The event the Undo button would revert, or null when there is nothing to undo. */
export function undoTarget(state: GameState): string | null {
  const entry = entriesNewestFirst(state).find(
    (e) => isEntryActive(e) && e.event.type !== 'event/reverted' && canRevert(state, e.event.id),
  );
  return entry?.event.id ?? null;
}

export function revertDraft(eventId: string, actor: Actor): EventDraftOf<'event/reverted'> {
  return { type: 'event/reverted', payload: { eventId }, actor };
}

/** The draft for one press of Undo, or null when there is nothing to undo. */
export function undoDraft(state: GameState, actor: Actor): EventDraftOf<'event/reverted'> | null {
  const target = undoTarget(state);
  return target === null ? null : revertDraft(target, actor);
}
