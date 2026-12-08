/**
 * Plays each animation exactly once per device (docs/SPEC.md → Animations → Implementation
 * rules). The cursor remembers the last event this device has animated; only events after it
 * play, and only when they arrived live. Anything else jumps straight to the final state:
 * - the first time a game is seen (a reload, opening a room game),
 * - another game, or a log that took another path (a handover swapped it),
 * - events up to `quietSeq`: they came from a reconnect catch-up or snapshot,
 * - an unusually large batch at once (more than MAX_LIVE_BATCH): that is a catch-up, too.
 */
import { applyEvent } from '../game/reducer';
import { initialState, type GameState } from '../game/state';
import type { GameEvent } from '../game/types';
import { played, type Played } from './moments';

/** More new events than this at once never animate (a whole game of defeats replaying). */
export const MAX_LIVE_BATCH = 20;

export type AnimCursor = {
  gameId: string | null;
  /** Seq of the last event passed (animated or skipped). */
  seq: number;
  /** Id of that event, to notice a log that was swapped. */
  lastId: string | null;
  /** The confirmed state after it. */
  state: GameState;
};

function replay(events: readonly GameEvent[]): GameState {
  return events.reduce(applyEvent, initialState());
}

/** A cursor at the end of the log: nothing in it will animate. */
export function cursorAt(gameId: string | null, events: readonly GameEvent[]): AnimCursor {
  return {
    gameId,
    seq: events.length,
    lastId: events.at(-1)?.id ?? null,
    state: replay(events),
  };
}

function continues(cursor: AnimCursor, gameId: string | null, events: readonly GameEvent[]) {
  if (gameId !== cursor.gameId || events.length < cursor.seq) return false;
  return cursor.seq === 0 || events[cursor.seq - 1]?.id === cursor.lastId;
}

/**
 * Moves the cursor to the end of `events` (the confirmed log of `gameId`) and returns the
 * moments to play: those of live events newer than the cursor and newer than `quietSeq`.
 */
export function advance(
  cursor: AnimCursor,
  gameId: string | null,
  events: readonly GameEvent[],
  quietSeq = 0,
): { cursor: AnimCursor; moments: Played[] } {
  if (!continues(cursor, gameId, events)) return { cursor: cursorAt(gameId, events), moments: [] };
  const fresh = events.slice(cursor.seq);
  if (fresh.length === 0) return { cursor, moments: [] };
  if (fresh.length > MAX_LIVE_BATCH) return { cursor: cursorAt(gameId, events), moments: [] };
  let state = cursor.state;
  const moments: Played[] = [];
  for (const event of fresh) {
    const next = applyEvent(state, event);
    if (event.seq > quietSeq) moments.push(...played(state, next, event));
    state = next;
  }
  return {
    // `fresh` is not empty, so neither is `events`.
    cursor: { gameId, seq: events.length, lastId: (events.at(-1) as GameEvent).id, state },
    moments,
  };
}
