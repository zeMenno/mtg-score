import type {
  CommanderRef,
  DayNight,
  EliminationCause,
  GameEndReason,
  RevertibleEvent,
  SeatColorId,
  SeatId,
} from './types';

/**
 * Bump when the shape of `GameState` changes: stored snapshots with another version are ignored
 * and the game is rebuilt by replaying its full log.
 * v2 (P2): commander damage, counters, custom counters, tokens, knockouts, table action effects.
 * v3 (P3): turns (active seat, turn start).
 */
export const STATE_VERSION = 3;

export type GamePhase = 'empty' | 'setup' | 'playing' | 'ended';

/** How and when a seat was knocked out (from `player/eliminated`). */
export type KnockOut = {
  cause: EliminationCause;
  /** The seat that knocked them out, when known. */
  by: SeatId | null;
  /** Seq of the elimination: KO order is the order of these. */
  seq: number;
  at: number;
};

export type SeatState = {
  id: SeatId;
  /** Empty = default name (the UI shows "Player n" in the current language). */
  name: string;
  color: SeatColorId | null;
  rosterId: string | null;
  /** 0, 1 or 2 commanders; no commanders still means one (unnamed) commander slot. */
  commanders: readonly CommanderRef[];
  life: number;
  configured: boolean;
  /**
   * Commander damage taken, by source commander (`cmdrKey(fromSeat, commanderIdx)`). Only
   * non-zero entries are kept, so a state after undo equals the state before.
   */
  commanderDamage: Readonly<Record<string, number>>;
  /** Counter values by `CounterKey`; only non-zero entries are kept. */
  counters: Readonly<Record<string, number>>;
  /** Custom counters that exist now: key `custom:<id>` → name. */
  customCounters: Readonly<Record<string, string>>;
  citysBlessing: boolean;
  /** Speed 0–4. */
  speed: number;
  /** Set while the seat is knocked out. */
  out: KnockOut | null;
};

export type GameResult = { reason: GameEndReason; winner: SeatId | null };

/** One seat's life change inside a table action. */
export type LifeChange = { seat: SeatId; delta: number };

/**
 * A revertible event the reducer remembers. `blockers` counts the active reverts that target it;
 * its effect is applied exactly when that count is 0. Table actions also remember the life
 * changes they expanded to (they depend on who was still in the game at that moment).
 */
export type LogEntry = {
  event: RevertibleEvent;
  blockers: number;
  changes?: readonly LifeChange[];
};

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
  /** Turn number: 1 when the game starts, +1 for every `turn/passed` (also extra turns). */
  turn: number;
  /** The seat whose turn it is (null before the game starts). */
  activeSeat: SeatId | null;
  /** When the current turn started (`at` of its `turn/passed`, or of `game/started`). */
  turnStartedAt: number | null;
  createdAt: number | null;
  startedAt: number | null;
  endedAt: number | null;
  result: GameResult | null;
  /** Holder of the Monarch, or null. */
  monarch: SeatId | null;
  /** Holder of the Initiative, or null. */
  initiative: SeatId | null;
  /** Day or night once a day/night card started it; null before. */
  dayNight: DayNight | null;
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
    activeSeat: null,
    turnStartedAt: null,
    createdAt: null,
    startedAt: null,
    endedAt: null,
    result: null,
    monarch: null,
    initiative: null,
    dayNight: null,
    entries: {},
  };
}

export function newSeat(id: SeatId, life: number): SeatState {
  return {
    id,
    name: '',
    color: null,
    rosterId: null,
    commanders: [],
    life,
    configured: false,
    commanderDamage: {},
    counters: {},
    customCounters: {},
    citysBlessing: false,
    speed: 0,
    out: null,
  };
}

export function getSeat(state: GameState, seat: SeatId): SeatState | undefined {
  return state.seats.find((s) => s.id === seat);
}

/** Key of one source commander in `commanderDamage`: seat and commander index. */
export function cmdrKey(fromSeat: SeatId, commanderIdx: number): string {
  return `${fromSeat}:${commanderIdx}`;
}

export function parseCmdrKey(key: string): { fromSeat: SeatId; commanderIdx: number } {
  const [from, idx] = key.split(':');
  return { fromSeat: Number(from), commanderIdx: Number(idx) };
}

/** Number of commander slots (a seat without named commanders still has one). */
export function commanderCount(seat: Pick<SeatState, 'commanders'>): number {
  return Math.max(1, seat.commanders.length);
}

export function counterValue(seat: Pick<SeatState, 'counters'>, counter: string): number {
  return seat.counters[counter] ?? 0;
}

export function commanderDamageFrom(
  seat: Pick<SeatState, 'commanderDamage'>,
  fromSeat: SeatId,
  commanderIdx: number,
): number {
  return seat.commanderDamage[cmdrKey(fromSeat, commanderIdx)] ?? 0;
}

export function isAlive(seat: Pick<SeatState, 'out'>): boolean {
  return seat.out === null;
}

export function aliveSeats(state: GameState): SeatState[] {
  return state.seats.filter(isAlive);
}

/** 1-based knockout order of a seat (1 = first out), or null while it is in the game. */
export function koOrder(state: GameState, seat: SeatId): number | null {
  const own = getSeat(state, seat)?.out;
  if (own == null) return null;
  return state.seats.filter((s) => s.out !== null && s.out.seq <= own.seq).length;
}

/**
 * The seat after `from` in seat order that is still in the game (wrapping around), `from` itself
 * when it is the only one left, or null when nobody is left.
 */
export function nextAliveSeat(state: GameState, from: SeatId): SeatId | null {
  const ids = state.seats.map((s) => s.id).sort((a, b) => a - b);
  const start = ids.indexOf(from);
  for (let i = 1; i <= ids.length; i++) {
    const id = ids[(start + i) % ids.length] as SeatId;
    if (isAlive(getSeat(state, id) as SeatState)) return id;
  }
  return null;
}
