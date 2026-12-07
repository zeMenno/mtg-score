/**
 * The pure reducer: `applyEvent(state, event) => state`. Never mutates its input.
 *
 * Undo is an `event/reverted` event that switches the target's effect off. Reverting a revert
 * switches the original back on (redo), so a revert chain alternates: off, on, off …
 */
import { getSeat, isEntryActive, type GameState, type LogEntry, type SeatState } from './state';
import type { P1_EVENT_TYPES } from './types';
import {
  MAX_LIFE_DELTA,
  MAX_NAME_LENGTH,
  MAX_SEATS,
  MAX_STARTING_LIFE,
  MIN_SEATS,
  MIN_STARTING_LIFE,
  SEAT_COLOR_IDS,
  TABLE_ACTOR,
  type GameEndReason,
  type GameEvent,
  type GameEventOf,
  type SeatId,
} from './types';

/** Why an event cannot be applied. Also used by P3 to answer intents with `reject`. */
export type RejectionCode =
  | 'seq'
  | 'actor'
  | 'phase'
  | 'seat'
  | 'payload'
  | 'target'
  | 'alreadyReverted'
  | 'duplicateId'
  | 'unsupported';

export class GameEventError extends Error {
  readonly code: RejectionCode;
  readonly event: GameEvent;

  constructor(code: RejectionCode, event: GameEvent) {
    super(`Cannot apply ${event.type} (seq ${event.seq}): ${code}`);
    this.name = 'GameEventError';
    this.code = code;
    this.event = event;
  }
}

const END_REASONS: readonly GameEndReason[] = ['manual', 'lastStanding', 'abandoned'];

function isInt(value: unknown): value is number {
  return Number.isInteger(value);
}

function isIntIn(value: unknown, min: number, max: number): boolean {
  return isInt(value) && value >= min && value <= max;
}

function hasSeat(state: GameState, seat: unknown): boolean {
  return isInt(seat) && getSeat(state, seat) !== undefined;
}

/**
 * What switching an event's effect on (`active`) or off does: a revert's effect is blocking its
 * target, so toggling a revert may toggle its target, and so on down the chain. Returns the
 * non-revert event whose effect finally changes and whether it turns on, or null when the chain
 * stops early because the next event stays blocked by another revert (no visible change).
 */
export function resolveToggle(
  entries: GameState['entries'],
  id: string,
  active: boolean,
): { entry: LogEntry; active: boolean } | null {
  let entry = entries[id] as LogEntry;
  let on = active;
  while (entry.event.type === 'event/reverted') {
    const target = entries[entry.event.payload.eventId] as LogEntry;
    // Turning a revert on blocks its target (a change only if it was unblocked); turning it off
    // unblocks it (a change only if this revert was its last blocker).
    if (target.blockers !== (on ? 0 : 1)) return null;
    entry = target;
    on = !on;
  }
  return { entry, active: on };
}

/** Follows revert targets to the life change or game end a revert chain is about. */
export function chainBase(
  entries: GameState['entries'],
  id: string,
): { entry: LogEntry; depth: number } {
  let entry = entries[id] as LogEntry;
  let depth = 0;
  while (entry.event.type === 'event/reverted') {
    entry = entries[entry.event.payload.eventId] as LogEntry;
    depth++;
  }
  return { entry, depth };
}

function checkSeatConfigured(
  state: GameState,
  event: GameEventOf<'seat/configured'>,
): RejectionCode | null {
  if (state.phase !== 'setup') return 'phase';
  const { seat, name, color, rosterId, commanders } = event.payload;
  if (!hasSeat(state, seat)) return 'seat';
  if (typeof name !== 'string' || name.trim().length > MAX_NAME_LENGTH) return 'payload';
  if (!(SEAT_COLOR_IDS as readonly unknown[]).includes(color)) return 'payload';
  if (rosterId !== undefined && (typeof rosterId !== 'string' || rosterId === '')) return 'payload';
  if (commanders !== undefined && !Array.isArray(commanders)) return 'payload';
  return null;
}

function checkRevert(state: GameState, event: GameEventOf<'event/reverted'>): RejectionCode | null {
  if (state.phase !== 'playing' && state.phase !== 'ended') return 'phase';
  const target = state.entries[event.payload.eventId];
  if (target === undefined) return 'target';
  if (!isEntryActive(target)) return 'alreadyReverted';
  const base = resolveToggle(state.entries, event.payload.eventId, false);
  const needed = base?.entry.event.type === 'game/ended' && !base.active ? 'ended' : 'playing';
  return state.phase === needed ? null : 'phase';
}

function checkPayload(state: GameState, event: GameEvent): RejectionCode | null {
  switch (event.type) {
    case 'game/created': {
      if (state.phase !== 'empty') return 'phase';
      const { startingLife, seatCount } = event.payload;
      if (!isIntIn(startingLife, MIN_STARTING_LIFE, MAX_STARTING_LIFE)) return 'payload';
      if (!isIntIn(seatCount, MIN_SEATS, MAX_SEATS)) return 'payload';
      return null;
    }
    case 'seat/configured':
      return checkSeatConfigured(state, event);
    case 'game/started':
      if (state.phase !== 'setup') return 'phase';
      return state.seats.every((s) => s.configured) ? null : 'seat';
    case 'life/changed': {
      if (state.phase !== 'playing') return 'phase';
      const { seat, delta, source } = event.payload;
      if (!hasSeat(state, seat)) return 'seat';
      if (source !== undefined && !hasSeat(state, source)) return 'seat';
      if (!isIntIn(delta, -MAX_LIFE_DELTA, MAX_LIFE_DELTA) || delta === 0) return 'payload';
      return null;
    }
    case 'game/ended': {
      if (state.phase !== 'playing') return 'phase';
      const { reason, winner } = event.payload;
      if (!END_REASONS.includes(reason)) return 'payload';
      if (winner !== undefined && !hasSeat(state, winner)) return 'seat';
      return null;
    }
    case 'event/reverted':
      return checkRevert(state, event);
    default:
      return 'unsupported';
  }
}

/** Returns why `event` cannot be applied to `state`, or null when it can. */
export function checkEvent(state: GameState, event: GameEvent): RejectionCode | null {
  if (event.seq !== state.seq + 1) return 'seq';
  if (typeof event.payload !== 'object' || (event.payload as unknown) === null) return 'payload';
  if (event.actor !== TABLE_ACTOR && !hasSeat(state, event.actor)) return 'actor';
  if (state.entries[event.id] !== undefined) return 'duplicateId';
  return checkPayload(state, event);
}

export function canApply(state: GameState, event: GameEvent): boolean {
  return checkEvent(state, event) === null;
}

function updateSeat(
  state: GameState,
  seat: SeatId,
  update: (seat: SeatState) => SeatState,
): GameState {
  return { ...state, seats: state.seats.map((s) => (s.id === seat ? update(s) : s)) };
}

function adjustLife(state: GameState, seat: SeatId, delta: number): GameState {
  return updateSeat(state, seat, (s) => ({ ...s, life: s.life + delta }));
}

function endGame(state: GameState, event: GameEventOf<'game/ended'>): GameState {
  return {
    ...state,
    phase: 'ended',
    endedAt: event.at,
    result: { reason: event.payload.reason, winner: event.payload.winner ?? null },
  };
}

function reopenGame(state: GameState): GameState {
  return { ...state, phase: 'playing', endedAt: null, result: null };
}

function withBlockers(state: GameState, id: string, change: number): GameState {
  const entry = state.entries[id] as LogEntry;
  return {
    ...state,
    entries: { ...state.entries, [id]: { ...entry, blockers: entry.blockers + change } },
  };
}

/** Applies (`on`) or removes the effect of a remembered event. */
function toggleEffect(state: GameState, entry: LogEntry, on: boolean): GameState {
  const event = entry.event;
  switch (event.type) {
    case 'life/changed':
      return adjustLife(state, event.payload.seat, on ? event.payload.delta : -event.payload.delta);
    case 'game/ended':
      return on ? endGame(state, event) : reopenGame(state);
    case 'event/reverted':
      return on ? block(state, event.payload.eventId) : unblock(state, event.payload.eventId);
  }
}

/** One more active revert targets `id`; its effect switches off if it was on. */
function block(state: GameState, id: string): GameState {
  const next = withBlockers(state, id, 1);
  const entry = next.entries[id] as LogEntry;
  return entry.blockers === 1 ? toggleEffect(next, entry, false) : next;
}

/** One active revert of `id` was switched off; its effect comes back when nothing blocks it. */
function unblock(state: GameState, id: string): GameState {
  const next = withBlockers(state, id, -1);
  const entry = next.entries[id] as LogEntry;
  return isEntryActive(entry) ? toggleEffect(next, entry, true) : next;
}

function remember(state: GameState, event: LogEntry['event']): GameState {
  return { ...state, entries: { ...state.entries, [event.id]: { event, blockers: 0 } } };
}

/** Events the P1 reducer implements (`checkEvent` rejects the others as `unsupported`). */
type ImplementedEvent = Extract<GameEvent, { type: (typeof P1_EVENT_TYPES)[number] }>;

/** Applies an event that `checkEvent` accepted. */
function reduceValid(state: GameState, event: ImplementedEvent): GameState {
  switch (event.type) {
    case 'game/created': {
      const { startingLife, seatCount } = event.payload;
      const seats: SeatState[] = Array.from({ length: seatCount }, (_, i) => ({
        id: i + 1,
        name: '',
        color: null,
        rosterId: null,
        commanders: [],
        life: startingLife,
        configured: false,
      }));
      return {
        ...state,
        phase: 'setup',
        gameId: event.id,
        startingLife,
        seats,
        createdAt: event.at,
      };
    }
    case 'seat/configured': {
      const { seat, name, color, rosterId, commanders } = event.payload;
      return updateSeat(state, seat, (s) => ({
        ...s,
        name: name.trim(),
        color,
        rosterId: rosterId ?? null,
        commanders: commanders ?? [],
        configured: true,
      }));
    }
    case 'game/started':
      return { ...state, phase: 'playing', turn: 1, startedAt: event.at };
    case 'life/changed':
      return adjustLife(remember(state, event), event.payload.seat, event.payload.delta);
    case 'game/ended':
      return endGame(remember(state, event), event);
    case 'event/reverted':
      return block(remember(state, event), event.payload.eventId);
  }
}

/** The reducer. Throws `GameEventError` for an event that `checkEvent` rejects. */
export function applyEvent(state: GameState, event: GameEvent): GameState {
  const rejection = checkEvent(state, event);
  if (rejection !== null) throw new GameEventError(rejection, event);
  return { ...reduceValid(state, event as ImplementedEvent), seq: event.seq };
}
