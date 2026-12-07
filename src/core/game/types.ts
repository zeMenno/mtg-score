/**
 * Game event model (docs/SPEC.md → Game state model). A game is an append-only list of
 * `GameEvent`s; everything shown is derived from it by the pure reducer in `reducer.ts`.
 */

/** 1-based seat number (1 … MAX_SEATS). Seat ids are stable for the whole game. */
export type SeatId = number;

/** Who pressed the button: a seat, or the shared table device itself (setup, shared tablet). */
export const TABLE_ACTOR = 'table';
export type Actor = SeatId | typeof TABLE_ACTOR;

export const MIN_SEATS = 1;
export const MAX_SEATS = 8;
export const MIN_STARTING_LIFE = 1;
export const MAX_STARTING_LIFE = 999;
/** Largest absolute value of a single life change (guards against runaway input). */
export const MAX_LIFE_DELTA = 9999;
export const MAX_NAME_LENGTH = 24;

/** Persisted seat colour ids. The UI maps them to its colour tokens (src/ui/theme/seats.ts). */
export const SEAT_COLOR_IDS = [
  'red',
  'sky',
  'yellow',
  'violet',
  'green',
  'orange',
  'magenta',
  'silver',
] as const;
export type SeatColorId = (typeof SEAT_COLOR_IDS)[number];

/** A commander on a seat (filled from P2/P5; Scryfall id once card data exists). */
export type CommanderRef = { name: string; scryfallId?: string };

/** Global tokens that move between players (P2). */
export type GlobalToken = 'monarch' | 'initiative' | 'day' | 'night' | 'citysBlessing' | 'speed';

/** Why a player left the game (P2 rules engine / P4 defeat animations). */
export type EliminationCause = 'life' | 'commander' | 'poison' | 'concede' | 'other';

/**
 * How a game ended: `manual` from the End game button, `lastStanding` from the rules engine (P2),
 * `abandoned` when a new game replaced one that was still running.
 */
export type GameEndReason = 'manual' | 'lastStanding' | 'abandoned';

/** Payload per event type. P1 implements the setup, life, revert and end events. */
export type EventPayloads = {
  'game/created': { startingLife: number; seatCount: number };
  'seat/configured': {
    seat: SeatId;
    /** Display name; empty means "use the default name for this seat" (translated by the UI). */
    name: string;
    color: SeatColorId;
    /** Friend from the device roster, when picked from it. */
    rosterId?: string;
    commanders?: readonly CommanderRef[];
  };
  'game/started': Record<string, never>;
  /** A manual change; rapid taps are batched into one event by the input layer. */
  'life/changed': { seat: SeatId; delta: number; source?: SeatId };
  // ---- Typed now, implemented from P2 on (the reducer rejects them as `unsupported`). ----
  'cmdr/damage': { target: SeatId; fromSeat: SeatId; commanderIdx: number; amount: number };
  'counter/changed': { seat: SeatId; counter: string; delta: number };
  'table/action': {
    kind: 'eachOpponent' | 'drain' | 'group';
    from: SeatId;
    targets: readonly SeatId[];
    amount: number;
  };
  'token/moved': { token: GlobalToken; from: SeatId | null; to: SeatId | null };
  'turn/passed': { from: SeatId; to: SeatId; extra?: boolean };
  'timer/started': { seat: SeatId };
  'timer/paused': { seat: SeatId };
  'player/eliminated': { seat: SeatId; cause: EliminationCause; by?: SeatId };
  'player/revived': { seat: SeatId };
  // ---- Undo and end ----
  /** Undo as a compensating event. Reverting a revert re-applies the original (redo). */
  'event/reverted': { eventId: string };
  'game/ended': { reason: GameEndReason; winner?: SeatId };
};

export type EventType = keyof EventPayloads;

export const EVENT_TYPES = [
  'game/created',
  'seat/configured',
  'game/started',
  'life/changed',
  'cmdr/damage',
  'counter/changed',
  'table/action',
  'token/moved',
  'turn/passed',
  'timer/started',
  'timer/paused',
  'player/eliminated',
  'player/revived',
  'event/reverted',
  'game/ended',
] as const satisfies readonly EventType[];

/** Event types the P1 reducer applies. The rest are rejected as `unsupported` until P2+. */
export const P1_EVENT_TYPES = [
  'game/created',
  'seat/configured',
  'game/started',
  'life/changed',
  'event/reverted',
  'game/ended',
] as const satisfies readonly EventType[];

export type GameEventOf<T extends EventType> = {
  /** ULID, unique across devices. */
  id: string;
  /** Total order: 1, 2, 3 … assigned locally in single-device mode, by the host in rooms. */
  seq: number;
  /** Turn number when it happened (0 during setup). */
  turn: number;
  actor: Actor;
  /** Milliseconds since the epoch, from the device that created the event. */
  at: number;
  type: T;
  payload: EventPayloads[T];
};

/** Discriminated union of every event. */
export type GameEvent = { [T in EventType]: GameEventOf<T> }[EventType];

/** Events that can be undone with `event/reverted` (setup events cannot). */
export type RevertibleType = 'life/changed' | 'game/ended' | 'event/reverted';
export type RevertibleEvent = Extract<GameEvent, { type: RevertibleType }>;

export const REVERTIBLE_TYPES: readonly EventType[] = [
  'life/changed',
  'game/ended',
  'event/reverted',
] satisfies readonly RevertibleType[];

export function isRevertible(event: GameEvent): event is RevertibleEvent {
  return REVERTIBLE_TYPES.includes(event.type);
}
