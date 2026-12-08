/**
 * The history log as structured items (the UI turns them into plain-language lines with `t()`).
 * Built by replaying the log, so every line knows the totals at the moment it happened.
 */
import { applyEvent, chainBase } from './reducer';
import {
  commanderDamageFrom,
  counterValue,
  getSeat,
  initialState,
  isEntryActive,
  koOrder,
  type GameState,
  type LifeChange,
  type LogEntry,
  type SeatState,
} from './state';
import type {
  CounterKey,
  CustomCounterKey,
  EliminationCause,
  GameEndReason,
  GameEvent,
  SeatId,
  TableActionKind,
  TokenMove,
} from './types';
import { casterGains } from './tableAction';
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
  /** Rooms: the host made this change for someone else ("changed by host"). */
  byHost: boolean;
};

export type HistoryItem =
  | (ItemBase & { kind: 'started'; seatCount: number; startingLife: number })
  | (ItemBase & { kind: 'life'; seat: SeatId; delta: number; lifeAfter: number })
  | (ItemBase & { kind: 'ended'; reason: GameEndReason; winner: SeatId | null })
  | (ItemBase & {
      kind: 'cmdr';
      target: SeatId;
      fromSeat: SeatId;
      commanderIdx: number;
      amount: number;
      /** Damage from this commander to the target right after, and the target's life. */
      totalAfter: number;
      lifeAfter: number;
    })
  | (ItemBase & {
      kind: 'counter';
      seat: SeatId;
      counter: CounterKey;
      delta: number;
      valueAfter: number;
      /** Name of a custom counter at that moment (null for the built-in counters). */
      name: string | null;
    })
  | (ItemBase & {
      kind: 'counterName';
      seat: SeatId;
      counter: CustomCounterKey;
      name: string | null;
      previous: string | null;
    })
  | (ItemBase & { kind: 'token'; move: TokenMove })
  | (ItemBase & {
      kind: 'turn';
      from: SeatId;
      to: SeatId;
      extra: boolean;
      /** The turn number that started. */
      turnAfter: number;
    })
  | (ItemBase & {
      kind: 'eliminated';
      seat: SeatId;
      cause: EliminationCause;
      by: SeatId | null;
      /** KO order at that moment (1 = first out). */
      order: number;
    })
  | (ItemBase & { kind: 'revived'; seat: SeatId })
  | (ItemBase & {
      kind: 'tableAction';
      action: TableActionKind;
      from: SeatId;
      amount: number;
      /** Net life change per seat (eliminated targets are not in it). */
      changes: readonly LifeChange[];
      /** Targets that were still in the game and lost `amount`. */
      hit: readonly SeatId[];
      /** Life the caster gained (drain, lifelink), before its own loss as a target. */
      gained: number;
      /** Targets that were already out and lost nothing. */
      skipped: readonly SeatId[];
    })
  | (ItemBase & {
      kind: 'revert';
      /** The change this undo/redo is about. */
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

function seatOf(state: GameState, seat: SeatId): SeatState {
  return getSeat(state, seat) as SeatState;
}

function lifeOf(state: GameState, seat: SeatId): number {
  return seatOf(state, seat).life;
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
    case 'cmdr/damage': {
      const { target, fromSeat, commanderIdx, amount } = event.payload;
      return {
        kind: 'cmdr',
        target,
        fromSeat,
        commanderIdx,
        amount,
        totalAfter: commanderDamageFrom(seatOf(after, target), fromSeat, commanderIdx),
        lifeAfter: lifeOf(after, target),
      };
    }
    case 'counter/changed': {
      const { seat, counter, delta } = event.payload;
      return {
        kind: 'counter',
        seat,
        counter,
        delta,
        valueAfter: counterValue(seatOf(after, seat), counter),
        name: seatOf(after, seat).customCounters[counter] ?? null,
      };
    }
    case 'counter/named': {
      const { seat, counter, name } = event.payload;
      return {
        kind: 'counterName',
        seat,
        counter,
        name: name === null ? null : (seatOf(after, seat).customCounters[counter] as string),
        previous: seatOf(before, seat).customCounters[counter] ?? null,
      };
    }
    case 'token/moved':
      return { kind: 'token', move: event.payload };
    case 'turn/passed':
      return {
        kind: 'turn',
        from: event.payload.from,
        to: event.payload.to,
        extra: event.payload.extra === true,
        turnAfter: after.turn,
      };
    case 'player/eliminated':
      return {
        kind: 'eliminated',
        seat: event.payload.seat,
        cause: event.payload.cause,
        by: event.payload.by ?? null,
        order: koOrder(after, event.payload.seat) as number,
      };
    case 'player/revived':
      return { kind: 'revived', seat: event.payload.seat };
    case 'table/action': {
      const { kind, from, targets, amount } = event.payload;
      const hit = targets.filter((t) => seatOf(before, t).out === null);
      return {
        kind: 'tableAction',
        action: kind,
        from,
        amount,
        // The reducer stores the expansion with every table action.
        changes: (after.entries[event.id] as LogEntry).changes as readonly LifeChange[],
        hit,
        gained: casterGains(kind) ? amount * hit.length : 0,
        skipped: targets.filter((t) => !hit.includes(t)),
      };
    }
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
      // Setup events are summarised by "game started"; chess-clock timers get lines in P5.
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
      byHost: event.byHost === true,
      active: entry === undefined || isEntryActive(entry),
      revertible: canRevert(final, event.id),
    };
  });
}
