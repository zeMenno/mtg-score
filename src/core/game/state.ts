import type { CommanderRef, GameEndReason, RevertibleEvent, SeatColorId, SeatId } from './types';

/**
 * Bump when the shape of `GameState` changes: stored snapshots with another version are ignored
 * and the game is rebuilt by replaying its full log.
 */
export const STATE_VERSION = 1;

export type GamePhase = 'empty' | 'setup' | 'playing' | 'ended';

export type SeatState = {
  id: SeatId;
  /** Empty = default name (the UI shows "Player n" in the current language). */
  name: string;
  color: SeatColorId | null;
  rosterId: string | null;
  commanders: readonly CommanderRef[];
  life: number;
  configured: boolean;
};

export type GameResult = { reason: GameEndReason; winner: SeatId | null };

/**
 * A revertible event the reducer remembers. `blockers` counts the active reverts that target it;
 * its effect is applied exactly when that count is 0.
 */
export type LogEntry = { event: RevertibleEvent; blockers: number };

export function isEntryActive(entry: LogEntry): boolean {
  return entry.blockers === 0;
}

/** Everything derived from the log. Plain JSON (snapshots are stored in IndexedDB). */
export type GameState = {
  version: typeof STATE_VERSION;
  phase: GamePhase;
  /** Id of the `game/created` event; null before it. */
  gameId: string | null;
  startingLife: number;
  seats: readonly SeatState[];
  /** Seq of the last applied event (0 = nothing applied). */
  seq: number;
  turn: number;
  createdAt: number | null;
  startedAt: number | null;
  endedAt: number | null;
  result: GameResult | null;
  /** Revertible events by id. */
  entries: Readonly<Record<string, LogEntry>>;
};

export function initialState(): GameState {
  return {
    version: STATE_VERSION,
    phase: 'empty',
    gameId: null,
    startingLife: 0,
    seats: [],
    seq: 0,
    turn: 0,
    createdAt: null,
    startedAt: null,
    endedAt: null,
    result: null,
    entries: {},
  };
}

export function getSeat(state: GameState, seat: SeatId): SeatState | undefined {
  return state.seats.find((s) => s.id === seat);
}
