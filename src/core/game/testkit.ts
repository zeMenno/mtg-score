/**
 * Deterministic builders for tests (core and outer layers). Not used by the app itself.
 */
import { appendLocal, type EventDraft } from './log';
import { setupDrafts, type GameSetup } from './setup';
import { initialState, type GameState } from './state';
import { SEAT_COLOR_IDS, TABLE_ACTOR, type GameEvent, type SeatId } from './types';

export type Played = { state: GameState; events: GameEvent[] };

/** Appends drafts one by one with ids `e<seq>` and times 1000, 1001, …. */
export function play(drafts: readonly EventDraft[], from: Played = empty()): Played {
  let { state } = from;
  const events = [...from.events];
  for (const draft of drafts) {
    const seq = state.seq + 1;
    const result = appendLocal(state, draft, { id: `e${seq}`, at: 1000 + seq });
    state = result.state;
    events.push(result.event);
  }
  return { state, events };
}

export function empty(): Played {
  return { state: initialState(), events: [] };
}

export function setupFor(seatCount: number, startingLife = 40): GameSetup {
  return {
    startingLife,
    seats: Array.from({ length: seatCount }, (_, i) => ({
      name: `P${i + 1}`,
      color: SEAT_COLOR_IDS[i % SEAT_COLOR_IDS.length] as (typeof SEAT_COLOR_IDS)[number],
    })),
  };
}

/** A started game with `seatCount` seats. */
export function startedGame(seatCount = 4, startingLife = 40): Played {
  return play(setupDrafts(setupFor(seatCount, startingLife)));
}

export function lifeDraft(seat: SeatId, delta: number): EventDraft {
  return { type: 'life/changed', actor: TABLE_ACTOR, payload: { seat, delta } };
}

export function revert(eventId: string): EventDraft {
  return { type: 'event/reverted', actor: TABLE_ACTOR, payload: { eventId } };
}

/** The part of the state players see (without the bookkeeping that undo adds). */
export function visible(state: GameState): Omit<GameState, 'seq' | 'entries'> {
  const { seq: _seq, entries: _entries, ...rest } = state;
  return rest;
}
