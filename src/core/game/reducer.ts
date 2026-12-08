/**
 * The pure reducer: `applyEvent(state, event) => state`. Never mutates its input.
 *
 * Undo is an `event/reverted` event that switches the target's effect off. Reverting a revert
 * switches the original back on (redo), so a revert chain alternates: off, on, off …
 */
import { cleanCounterName, isCustomKey, seatHasCounter } from './counters';
import { isRegisterEvent, refreshSlot, writeSlot } from './registers';
import {
  cmdrKey,
  commanderCount,
  getSeat,
  isEntryActive,
  newSeat,
  nextAliveSeat,
  type GameState,
  type LifeChange,
  type LogEntry,
  type SeatState,
} from './state';
import { casterMayBeTarget, expandTableAction } from './tableAction';
import type { IMPLEMENTED_EVENT_TYPES } from './types';
import {
  MAX_COMMANDERS,
  MAX_COMMANDER_NAME_LENGTH,
  MAX_COUNTER_VALUE,
  MAX_CUSTOM_COUNTERS,
  MAX_LIFE_DELTA,
  MAX_NAME_LENGTH,
  MAX_SEATS,
  MAX_SPEED,
  MAX_STARTING_LIFE,
  MIN_SEATS,
  MIN_STARTING_LIFE,
  SEAT_COLOR_IDS,
  TABLE_ACTION_KINDS,
  TABLE_ACTOR,
  type CommanderRef,
  type EliminationCause,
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
  | 'unsupported'
  /** The seat it changes is knocked out (or every target of a table action is). */
  | 'eliminated'
  /** It would take a counter or commander damage below 0 or past its maximum. */
  | 'range'
  /** Its `from` no longer matches the current value (someone changed it first). */
  | 'stale';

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
const DAY_NIGHT: readonly unknown[] = ['day', 'night'];
const CAUSES: readonly EliminationCause[] = ['life', 'commander', 'poison', 'concede', 'other'];

function isInt(value: unknown): value is number {
  return Number.isInteger(value);
}

function isIntIn(value: unknown, min: number, max: number): boolean {
  return isInt(value) && value >= min && value <= max;
}

function hasSeat(state: GameState, seat: unknown): boolean {
  return isInt(seat) && getSeat(state, seat) !== undefined;
}

/** 'seat' for an unknown seat, 'eliminated' for a knocked-out one, null when it is in play. */
function checkLiveSeat(state: GameState, seat: unknown): RejectionCode | null {
  if (!hasSeat(state, seat)) return 'seat';
  return (getSeat(state, seat as SeatId) as SeatState).out === null ? null : 'eliminated';
}

function isCommanderRef(value: unknown): value is CommanderRef {
  if (typeof value !== 'object' || value === null) return false;
  const { name, scryfallId } = value as Record<string, unknown>;
  if (typeof name !== 'string' || name.trim().length > MAX_COMMANDER_NAME_LENGTH) return false;
  return scryfallId === undefined || (typeof scryfallId === 'string' && scryfallId !== '');
}

/** Counters and commander damage never go below 0 or past the maximum. */
function inRange(state: GameState): boolean {
  return state.seats.every(
    (s) =>
      Object.values(s.counters).every((v) => v >= 0 && v <= MAX_COUNTER_VALUE) &&
      Object.values(s.commanderDamage).every((v) => v >= 0 && v <= MAX_COUNTER_VALUE),
  );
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
  if (commanders === undefined) return null;
  if (!Array.isArray(commanders) || commanders.length > MAX_COMMANDERS) return 'payload';
  return commanders.every(isCommanderRef) ? null : 'payload';
}

function checkRevert(state: GameState, event: GameEventOf<'event/reverted'>): RejectionCode | null {
  if (state.phase !== 'playing' && state.phase !== 'ended') return 'phase';
  const target = state.entries[event.payload.eventId];
  if (target === undefined) return 'target';
  if (!isEntryActive(target)) return 'alreadyReverted';
  const base = resolveToggle(state.entries, event.payload.eventId, false);
  const needed = base?.entry.event.type === 'game/ended' && !base.active ? 'ended' : 'playing';
  if (state.phase !== needed) return 'phase';
  if (base?.entry.event.type === 'turn/passed' && !turnToggleAllowed(state, base)) return 'stale';
  // Undoing an old change may not leave a counter or commander damage below 0.
  return inRange(block(remember(state, event), event.payload.eventId)) ? null : 'range';
}

/** Active turn passes newer than `seq`. */
function hasNewerActivePass(state: GameState, seq: number): boolean {
  return Object.values(state.entries).some(
    (e) => e.event.type === 'turn/passed' && e.event.seq > seq && isEntryActive(e),
  );
}

/**
 * Turns form a chain, so only the newest pass may be undone, and a pass may only be redone when
 * it continues from the current active seat with nothing newer in effect.
 */
function turnToggleAllowed(state: GameState, base: { entry: LogEntry; active: boolean }): boolean {
  const event = base.entry.event as GameEventOf<'turn/passed'>;
  if (hasNewerActivePass(state, event.seq)) return false;
  return !base.active || event.payload.from === state.activeSeat;
}

function checkTurnPass(state: GameState, event: GameEventOf<'turn/passed'>): RejectionCode | null {
  const { from, to, extra } = event.payload;
  if (extra !== undefined && typeof extra !== 'boolean') return 'payload';
  if (!hasSeat(state, from) || !hasSeat(state, to)) return 'seat';
  if (from !== state.activeSeat) return 'stale';
  const live = checkLiveSeat(state, to);
  if (live !== null) return live;
  const expected = extra === true ? from : nextAliveSeat(state, from);
  return to === expected ? null : 'payload';
}

function checkCommanderDamage(
  state: GameState,
  event: GameEventOf<'cmdr/damage'>,
): RejectionCode | null {
  const { target, fromSeat, commanderIdx, amount } = event.payload;
  const live = checkLiveSeat(state, target);
  if (live !== null) return live;
  if (!hasSeat(state, fromSeat)) return 'seat';
  if (fromSeat === target) return 'payload';
  const source = getSeat(state, fromSeat) as SeatState;
  if (!isIntIn(commanderIdx, 0, commanderCount(source) - 1)) return 'payload';
  if (!isIntIn(amount, -MAX_LIFE_DELTA, MAX_LIFE_DELTA) || amount === 0) return 'payload';
  const taken = (getSeat(state, target) as SeatState).commanderDamage[
    cmdrKey(fromSeat, commanderIdx)
  ];
  const total = (taken ?? 0) + amount;
  return total < 0 || total > MAX_COUNTER_VALUE ? 'range' : null;
}

function checkCounter(
  state: GameState,
  event: GameEventOf<'counter/changed'>,
): RejectionCode | null {
  const { seat, counter, delta } = event.payload;
  const live = checkLiveSeat(state, seat);
  if (live !== null) return live;
  const target = getSeat(state, seat) as SeatState;
  if (!seatHasCounter(target, counter)) return 'payload';
  if (!isIntIn(delta, -MAX_COUNTER_VALUE, MAX_COUNTER_VALUE) || delta === 0) return 'payload';
  const total = (target.counters[counter] ?? 0) + delta;
  return total < 0 || total > MAX_COUNTER_VALUE ? 'range' : null;
}

function checkCounterName(
  state: GameState,
  event: GameEventOf<'counter/named'>,
): RejectionCode | null {
  const { seat, counter, name } = event.payload;
  const live = checkLiveSeat(state, seat);
  if (live !== null) return live;
  if (!isCustomKey(counter)) return 'payload';
  const target = getSeat(state, seat) as SeatState;
  const current = target.customCounters[counter];
  if (name === null) return current === undefined ? 'target' : null;
  const clean = cleanCounterName(name);
  if (clean === null || clean === current) return 'payload';
  const count = Object.keys(target.customCounters).length;
  return current === undefined && count >= MAX_CUSTOM_COUNTERS ? 'range' : null;
}

function checkToken(state: GameState, event: GameEventOf<'token/moved'>): RejectionCode | null {
  const p = event.payload;
  switch (p.token) {
    case 'monarch':
    case 'initiative': {
      if (p.to !== null) {
        const live = checkLiveSeat(state, p.to);
        if (live !== null) return live;
      }
      if (p.from !== state[p.token]) return 'stale';
      return p.from === p.to ? 'payload' : null;
    }
    case 'dayNight':
      // Stored or received data may not match the types.
      if (!DAY_NIGHT.includes(p.to)) return 'payload';
      if (p.from !== state.dayNight) return 'stale';
      return p.from === p.to ? 'payload' : null;
    case 'citysBlessing':
    case 'speed': {
      const live = checkLiveSeat(state, p.seat);
      if (live !== null) return live;
      const seat = getSeat(state, p.seat) as SeatState;
      const valid = p.token === 'speed' ? isIntIn(p.to, 0, MAX_SPEED) : typeof p.to === 'boolean';
      if (!valid) return 'payload';
      if (p.from !== (p.token === 'speed' ? seat.speed : seat.citysBlessing)) return 'stale';
      return p.from === p.to ? 'payload' : null;
    }
    default:
      return 'payload';
  }
}

function checkTableAction(
  state: GameState,
  event: GameEventOf<'table/action'>,
): RejectionCode | null {
  const { kind, from, targets, amount } = event.payload;
  if (!TABLE_ACTION_KINDS.includes(kind)) return 'payload';
  const live = checkLiveSeat(state, from);
  if (live !== null) return live;
  if (!isIntIn(amount, 1, MAX_LIFE_DELTA)) return 'payload';
  if (!Array.isArray(targets) || targets.length === 0) return 'payload';
  if (new Set(targets).size !== targets.length) return 'payload';
  if (!targets.every((t) => hasSeat(state, t))) return 'seat';
  if (!casterMayBeTarget(kind) && targets.includes(from)) return 'payload';
  return expandTableAction(state, event.payload).length > 0 ? null : 'eliminated';
}

function checkElimination(
  state: GameState,
  event: GameEventOf<'player/eliminated'>,
): RejectionCode | null {
  const { seat, cause, by } = event.payload;
  const live = checkLiveSeat(state, seat);
  if (live !== null) return live;
  if (!CAUSES.includes(cause)) return 'payload';
  if (by !== undefined && !hasSeat(state, by)) return 'seat';
  return by === seat ? 'payload' : null;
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
    case 'game/started': {
      if (state.phase !== 'setup') return 'phase';
      const { first } = event.payload;
      if (first !== undefined && !hasSeat(state, first)) return 'seat';
      return state.seats.every((s) => s.configured) ? null : 'seat';
    }
    case 'turn/passed':
      return state.phase === 'playing' ? checkTurnPass(state, event) : 'phase';
    case 'life/changed': {
      if (state.phase !== 'playing') return 'phase';
      const { seat, delta, source } = event.payload;
      const live = checkLiveSeat(state, seat);
      if (live !== null) return live;
      if (source !== undefined && !hasSeat(state, source)) return 'seat';
      if (!isIntIn(delta, -MAX_LIFE_DELTA, MAX_LIFE_DELTA) || delta === 0) return 'payload';
      return null;
    }
    case 'cmdr/damage':
      return state.phase === 'playing' ? checkCommanderDamage(state, event) : 'phase';
    case 'counter/changed':
      return state.phase === 'playing' ? checkCounter(state, event) : 'phase';
    case 'counter/named':
      return state.phase === 'playing' ? checkCounterName(state, event) : 'phase';
    case 'token/moved':
      return state.phase === 'playing' ? checkToken(state, event) : 'phase';
    case 'table/action':
      return state.phase === 'playing' ? checkTableAction(state, event) : 'phase';
    case 'player/eliminated':
      return state.phase === 'playing' ? checkElimination(state, event) : 'phase';
    case 'player/revived': {
      if (state.phase !== 'playing') return 'phase';
      const { seat } = event.payload;
      if (!hasSeat(state, seat)) return 'seat';
      return (getSeat(state, seat) as SeatState).out === null ? 'target' : null;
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

/** Adds to a counter-like record, dropping entries that return to 0. */
function addTo(
  record: Readonly<Record<string, number>>,
  key: string,
  delta: number,
): Record<string, number> {
  const { [key]: current = 0, ...rest } = record;
  const value = current + delta;
  return value === 0 ? rest : { ...rest, [key]: value };
}

function commanderDamage(
  state: GameState,
  event: GameEventOf<'cmdr/damage'>,
  sign: 1 | -1,
): GameState {
  const { target, fromSeat, commanderIdx, amount } = event.payload;
  const damage = sign * amount;
  return updateSeat(state, target, (s) => ({
    ...s,
    life: s.life - damage,
    commanderDamage: addTo(s.commanderDamage, cmdrKey(fromSeat, commanderIdx), damage),
  }));
}

function changeCounter(
  state: GameState,
  event: GameEventOf<'counter/changed'>,
  sign: 1 | -1,
): GameState {
  const { seat, counter, delta } = event.payload;
  return updateSeat(state, seat, (s) => ({
    ...s,
    counters: addTo(s.counters, counter, sign * delta),
  }));
}

function applyChanges(state: GameState, changes: readonly LifeChange[], sign: 1 | -1): GameState {
  return changes.reduce((next, c) => adjustLife(next, c.seat, sign * c.delta), state);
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

/** When the newest pass still in effect started its turn (or the game start). */
function currentTurnStart(state: GameState): number | null {
  const newest = Object.values(state.entries)
    .filter((e) => e.event.type === 'turn/passed' && isEntryActive(e))
    .sort((a, b) => b.event.seq - a.event.seq)[0];
  return newest === undefined ? state.startedAt : newest.event.at;
}

function passTurn(state: GameState, event: GameEventOf<'turn/passed'>, on: boolean): GameState {
  if (on) {
    return {
      ...state,
      activeSeat: event.payload.to,
      turn: state.turn + 1,
      turnStartedAt: event.at,
    };
  }
  const back = { ...state, activeSeat: event.payload.from, turn: state.turn - 1 };
  return { ...back, turnStartedAt: currentTurnStart(back) };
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
  const sign = on ? 1 : -1;
  if (isRegisterEvent(event)) return refreshSlot(state, event);
  switch (event.type) {
    case 'life/changed':
      return adjustLife(state, event.payload.seat, sign * event.payload.delta);
    case 'cmdr/damage':
      return commanderDamage(state, event, sign);
    case 'counter/changed':
      return changeCounter(state, event, sign);
    case 'table/action':
      return applyChanges(state, entry.changes as readonly LifeChange[], sign);
    case 'turn/passed':
      return passTurn(state, event, on);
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

function remember(
  state: GameState,
  event: LogEntry['event'],
  changes?: readonly LifeChange[],
): GameState {
  const entry: LogEntry =
    changes === undefined ? { event, blockers: 0 } : { event, blockers: 0, changes };
  return { ...state, entries: { ...state.entries, [event.id]: entry } };
}

/** Events the reducer implements (`checkEvent` rejects the others as `unsupported`). */
type ImplementedEvent = Extract<GameEvent, { type: (typeof IMPLEMENTED_EVENT_TYPES)[number] }>;

/** Applies an event that `checkEvent` accepted. */
function reduceValid(state: GameState, event: ImplementedEvent): GameState {
  switch (event.type) {
    case 'game/created': {
      const { startingLife, seatCount } = event.payload;
      const seats: SeatState[] = Array.from({ length: seatCount }, (_, i) =>
        newSeat(i + 1, startingLife),
      );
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
        commanders: (commanders ?? []).map((c) => ({ ...c, name: c.name.trim() })),
        configured: true,
      }));
    }
    case 'game/started':
      return {
        ...state,
        phase: 'playing',
        turn: 1,
        startedAt: event.at,
        activeSeat: event.payload.first ?? (state.seats[0] as SeatState).id,
        turnStartedAt: event.at,
      };
    case 'turn/passed':
      return passTurn(remember(state, event), event, true);
    case 'life/changed':
      return adjustLife(remember(state, event), event.payload.seat, event.payload.delta);
    case 'cmdr/damage':
      return commanderDamage(remember(state, event), event, 1);
    case 'counter/changed':
      return changeCounter(remember(state, event), event, 1);
    case 'table/action': {
      const changes = expandTableAction(state, event.payload);
      return applyChanges(remember(state, event, changes), changes, 1);
    }
    case 'counter/named':
    case 'token/moved':
    case 'player/eliminated':
    case 'player/revived':
      // The newest event of a slot sets its value.
      return writeSlot(remember(state, event), event, event);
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
