/**
 * The history log as structured items (the UI turns them into plain-language lines with `t()`).
 * Built by replaying the log, so every line knows the totals at the moment it happened.
 */
import { applyEvent, chainBase } from './reducer';
import { getSeat, initialState, isEntryActive, type GameState } from './state';
import type { GameEndReason, GameEvent, SeatId } from './types';
import { canRevert } from './undo';

type ItemBase = {
  id: string;
  seq: number;
  at: number;
  turn: number;
  /** Whether the event's effect is applied now (false once undone). */
  active: boolean;
  /** Whether tapping it may revert it now (undo, or redo for an undo line). */
  revertible: boolean;
};

export type HistoryItem =
  | (ItemBase & { kind: 'started'; seatCount: number; startingLife: number })
  | (ItemBase & { kind: 'life'; seat: SeatId; delta: number; lifeAfter: number })
  | (ItemBase & { kind: 'ended'; reason: GameEndReason; winner: SeatId | null })
  | (ItemBase & {
      kind: 'revert';
      /** The life change or game end this undo/redo is about. */
      baseId: string;
      /** True when this line re-applied the base event (a redo). */
      redo: boolean;
      /** Life of the affected seat right after this line, for life changes. */
      lifeAfter: number | null;
    });

type Detail = HistoryItem extends infer I
  ? I extends unknown
    ? Omit<I, keyof ItemBase>
    : never
  : never;

function lifeOf(state: GameState, seat: SeatId): number {
  return (getSeat(state, seat) as { life: number }).life;
}

function describe(before: GameState, after: GameState, event: GameEvent): Detail | null {
  switch (event.type) {
    case 'game/started':
      return { kind: 'started', seatCount: after.seats.length, startingLife: after.startingLife };
    case 'life/changed':
      return {
        kind: 'life',
        seat: event.payload.seat,
        delta: event.payload.delta,
        lifeAfter: lifeOf(after, event.payload.seat),
      };
    case 'game/ended':
      return {
        kind: 'ended',
        reason: event.payload.reason,
        winner: event.payload.winner ?? null,
      };
    case 'event/reverted': {
      const base = chainBase(before.entries, event.payload.eventId);
      const baseEvent = base.entry.event;
      return {
        kind: 'revert',
        baseId: baseEvent.id,
        // Undoing an undo is a redo, undoing that is an undo again, …
        redo: base.depth % 2 === 1,
        lifeAfter: baseEvent.type === 'life/changed' ? lifeOf(after, baseEvent.payload.seat) : null,
      };
    }
    default:
      // Setup events are summarised by "game started"; P2+ types get lines when implemented.
      return null;
  }
}

/** History items in log order (oldest first). */
export function buildHistory(events: readonly GameEvent[]): HistoryItem[] {
  const drafts: { event: GameEvent; detail: Detail }[] = [];
  let state = initialState();
  for (const event of events) {
    const next = applyEvent(state, event);
    const detail = describe(state, next, event);
    if (detail !== null) drafts.push({ event, detail });
    state = next;
  }
  const final = state;
  return drafts.map(({ event, detail }) => {
    const entry = final.entries[event.id];
    return {
      ...detail,
      id: event.id,
      seq: event.seq,
      at: event.at,
      turn: event.turn,
      active: entry === undefined || isEntryActive(entry),
      revertible: canRevert(final, event.id),
    };
  });
}
