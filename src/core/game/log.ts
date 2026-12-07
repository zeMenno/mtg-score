/**
 * Building events. The UI says *what* happened (an `EventDraft`); the log stamps it with an id,
 * time, turn and seq. Ids and time are passed in, so core stays deterministic.
 *
 * Single-device mode: `appendLocal` assigns `seq = state.seq + 1` and applies the event.
 * Rooms (P3): a guest builds an `UnsequencedEvent` with `prepareEvent` and sends it as an intent;
 * the host gives it the next seq with `sequenceEvent`, applies it and broadcasts it.
 */
import { applyEvent } from './reducer';
import type { GameState } from './state';
import type { Actor, EventPayloads, EventType, GameEvent } from './types';

export type EventDraftOf<T extends EventType> = {
  type: T;
  payload: EventPayloads[T];
  actor: Actor;
};
export type EventDraft = { [T in EventType]: EventDraftOf<T> }[EventType];

/** Identity and time for a new event, produced outside core (ULID + Date.now()). */
export type EventStamp = { id: string; at: number };

type WithoutSeq<E> = E extends GameEvent ? Omit<E, 'seq'> : never;
/** An event that has not been put in order yet (a P3 intent). */
export type UnsequencedEvent = WithoutSeq<GameEvent>;

export function prepareEvent(draft: EventDraft, stamp: EventStamp, turn: number): UnsequencedEvent {
  return { ...draft, id: stamp.id, at: stamp.at, turn };
}

export function sequenceEvent(event: UnsequencedEvent, seq: number): GameEvent {
  return { ...event, seq };
}

/** Stamps a draft as the next event of `state` (seq = state.seq + 1, current turn). */
export function stampEvent(state: GameState, draft: EventDraft, stamp: EventStamp): GameEvent {
  return sequenceEvent(prepareEvent(draft, stamp, state.turn), state.seq + 1);
}

/** Stamps and applies a draft locally. Throws `GameEventError` when it is not allowed. */
export function appendLocal(
  state: GameState,
  draft: EventDraft,
  stamp: EventStamp,
): { state: GameState; event: GameEvent } {
  const event = stampEvent(state, draft, stamp);
  return { state: applyEvent(state, event), event };
}

/** Narrows an event to one type. */
export function isEventOf<T extends EventType>(
  event: GameEvent,
  type: T,
): event is Extract<GameEvent, { type: T }> {
  return event.type === type;
}
