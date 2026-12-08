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
/** A seat has one commander, or two with a partner / background (tracked separately). */
export const MAX_COMMANDERS = 2;
export const MAX_COMMANDER_NAME_LENGTH = 80;
/** Largest value a counter (poison, tax, mana, custom …) can reach. */
export const MAX_COUNTER_VALUE = 9999;
/** Custom named counters per seat. */
export const MAX_CUSTOM_COUNTERS = 12;
export const MAX_COUNTER_NAME_LENGTH = 24;
/** Start your engines: speed goes from 0 to 4. */
export const MAX_SPEED = 4;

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

/**
 * A commander on a seat. The name is typed in setup (empty = unnamed: the UI shows "Commander" or
 * "Partner"); the Scryfall id is filled once card search exists (P5).
 */
export type CommanderRef = { name: string; scryfallId?: string };

/** Counters every seat has (besides mana, commander tax and custom counters). */
export const BASIC_COUNTERS = [
  'poison',
  'energy',
  'experience',
  'rad',
  'tickets',
  'storm',
] as const;
export type BasicCounter = (typeof BASIC_COUNTERS)[number];
export const MANA_COLORS = ['W', 'U', 'B', 'R', 'G', 'C'] as const;
export type ManaColor = (typeof MANA_COLORS)[number];
/**
 * Counter keys: a basic counter, `mana:<colour>`, `tax:<commander index>` (commander tax per
 * commander) or `custom:<id>` (a custom counter created with `counter/named`).
 */
export type CounterKey = BasicCounter | `mana:${ManaColor}` | `tax:${number}` | `custom:${string}`;
export type CustomCounterKey = `custom:${string}`;

/** Tokens held by one seat at a time (or nobody). */
export type SeatToken = 'monarch' | 'initiative';
export type DayNight = 'day' | 'night';
/** Global tokens (P2): Monarch, Initiative, day/night, City's Blessing, speed. */
export type GlobalToken = SeatToken | 'dayNight' | 'citysBlessing' | 'speed';

/**
 * A token change. `from` is the value it replaces, so a stale request is refused and the
 * history can say "from Anna to Bas".
 * - monarch / initiative: the holding seat (null = nobody holds it).
 * - dayNight: the table-wide day/night state (null = neither yet).
 * - citysBlessing: whether `seat` has it (permanent; removing it is a correction).
 * - speed: `seat`'s speed 0–4 (normally only goes up; lowering it is a correction).
 */
export type TokenMove =
  | { token: SeatToken; from: SeatId | null; to: SeatId | null }
  | { token: 'dayNight'; from: DayNight | null; to: DayNight }
  | { token: 'citysBlessing'; seat: SeatId; from: boolean; to: boolean }
  | { token: 'speed'; seat: SeatId; from: number; to: number };

/**
 * Table actions, expanded into individual life changes by the reducer:
 * - eachOpponent: every target loses `amount`.
 * - drain: every target loses `amount`; the caster gains the total actually lost.
 * - lifelink: every target is dealt `amount` damage; the caster gains the total dealt.
 * - group: every chosen target loses `amount` (the caster may be one of them).
 * Targets that are already eliminated lose nothing and count for nothing.
 */
export type TableActionKind = 'eachOpponent' | 'drain' | 'lifelink' | 'group';
export const TABLE_ACTION_KINDS = [
  'eachOpponent',
  'drain',
  'lifelink',
  'group',
] as const satisfies readonly TableActionKind[];

/** Why a player left the game (P2 rules engine / P4 defeat animations). */
export type EliminationCause = 'life' | 'commander' | 'poison' | 'concede' | 'other';

/**
 * How a game ended: `manual` from the End game button, `lastStanding` from the rules engine (P2),
 * `abandoned` when a new game replaced one that was still running.
 */
export type GameEndReason = 'manual' | 'lastStanding' | 'abandoned';

/** Payload per event type. Everything except turns and timers (P3) is implemented. */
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
  /** `first`: the seat that takes the first turn (seat 1 when absent). */
  'game/started': { first?: SeatId };
  /** A manual change; rapid taps are batched into one event by the input layer. */
  'life/changed': { seat: SeatId; delta: number; source?: SeatId };
  /**
   * Combat damage from `fromSeat`'s commander number `commanderIdx` (0, or 1 for a partner).
   * Lowers the target's life by the same amount in the same event. A negative amount is a
   * correction (it gives the life back); the accumulated damage never goes below 0.
   */
  'cmdr/damage': { target: SeatId; fromSeat: SeatId; commanderIdx: number; amount: number };
  'counter/changed': { seat: SeatId; counter: CounterKey; delta: number };
  /** Creates (name, when it has none), renames, or removes (null) a custom counter. */
  'counter/named': { seat: SeatId; counter: CustomCounterKey; name: string | null };
  'table/action': {
    kind: TableActionKind;
    from: SeatId;
    targets: readonly SeatId[];
    amount: number;
  };
  'token/moved': TokenMove;
  /**
   * The active player `from` ends their turn and `to` (the next seat still in the game, in seat
   * order) starts the next one. `extra`: an extra turn, so `to` is `from` again. Every pass,
   * extra or not, starts a new turn number.
   */
  'turn/passed': { from: SeatId; to: SeatId; extra?: boolean };
  // ---- Typed now, implemented in P5 (the reducer rejects them as `unsupported`). ----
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
  'counter/named',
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

/** Event types the reducer applies. The rest (chess-clock timers) are `unsupported` until P5. */
export const IMPLEMENTED_EVENT_TYPES = [
  'game/created',
  'seat/configured',
  'game/started',
  'life/changed',
  'cmdr/damage',
  'counter/changed',
  'counter/named',
  'table/action',
  'token/moved',
  'turn/passed',
  'player/eliminated',
  'player/revived',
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
  /**
   * Rooms: set by the host when it made this change for someone else using its host rights
   * (shown as "changed by host" in the history). The reducer ignores it.
   */
  byHost?: true;
};

/** Discriminated union of every event. */
export type GameEvent = { [T in EventType]: GameEventOf<T> }[EventType];

/** Events that can be undone with `event/reverted` (setup events cannot). */
export type RevertibleType =
  | 'life/changed'
  | 'cmdr/damage'
  | 'counter/changed'
  | 'counter/named'
  | 'table/action'
  | 'token/moved'
  | 'turn/passed'
  | 'player/eliminated'
  | 'player/revived'
  | 'game/ended'
  | 'event/reverted';
export type RevertibleEvent = Extract<GameEvent, { type: RevertibleType }>;

export const REVERTIBLE_TYPES: readonly EventType[] = [
  'life/changed',
  'cmdr/damage',
  'counter/changed',
  'counter/named',
  'table/action',
  'token/moved',
  'turn/passed',
  'player/eliminated',
  'player/revived',
  'game/ended',
  'event/reverted',
] satisfies readonly RevertibleType[];

export function isRevertible(event: GameEvent): event is RevertibleEvent {
  return REVERTIBLE_TYPES.includes(event.type);
}
