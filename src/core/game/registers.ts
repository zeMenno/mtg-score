/**
 * "Register" events set a value instead of adding to one: token moves, custom counter names and
 * knockouts. Each writes one slot (the Monarch, Anna's speed, Bas being out, …), and the slot's
 * value is always the one written by the newest event in that slot that is not undone (or the
 * default when there is none). That keeps undo and redo of any of them, in any order, consistent.
 */
import { cleanCounterName } from './counters';
import type { GameState, KnockOut, LogEntry, SeatState } from './state';
import type { GameEventOf, RevertibleEvent, SeatId } from './types';

export type RegisterEvent = Extract<
  RevertibleEvent,
  { type: 'token/moved' | 'counter/named' | 'player/eliminated' | 'player/revived' }
>;

export function isRegisterEvent(event: RevertibleEvent): event is RegisterEvent {
  return (
    event.type === 'token/moved' ||
    event.type === 'counter/named' ||
    event.type === 'player/eliminated' ||
    event.type === 'player/revived'
  );
}

/** The slot an event writes. */
export function slotOf(event: RegisterEvent): string {
  switch (event.type) {
    case 'token/moved': {
      const p = event.payload;
      return p.token === 'citysBlessing' || p.token === 'speed' ? `${p.token}:${p.seat}` : p.token;
    }
    case 'counter/named':
      return `name:${event.payload.seat}:${event.payload.counter}`;
    case 'player/eliminated':
    case 'player/revived':
      return `out:${event.payload.seat}`;
  }
}

function updateSeat(
  state: GameState,
  seat: SeatId,
  update: (seat: SeatState) => SeatState,
): GameState {
  return { ...state, seats: state.seats.map((s) => (s.id === seat ? update(s) : s)) };
}

function knockOut(event: GameEventOf<'player/eliminated'>): KnockOut {
  return {
    cause: event.payload.cause,
    by: event.payload.by ?? null,
    seq: event.seq,
    at: event.at,
  };
}

function writeToken(
  state: GameState,
  slot: GameEventOf<'token/moved'>,
  source: GameEventOf<'token/moved'> | null,
): GameState {
  const p = slot.payload;
  const to = source?.payload.to ?? null;
  switch (p.token) {
    case 'monarch':
    case 'initiative':
    case 'dayNight':
      return { ...state, [p.token]: to };
    case 'citysBlessing':
      return updateSeat(state, p.seat, (s) => ({ ...s, citysBlessing: to === true }));
    case 'speed':
      return updateSeat(state, p.seat, (s) => ({ ...s, speed: (to as number | null) ?? 0 }));
  }
}

/**
 * Writes the slot of `slot` with the value of `source` (an event of the same slot), or the
 * slot's default when `source` is null.
 */
export function writeSlot(
  state: GameState,
  slot: RegisterEvent,
  source: RegisterEvent | null,
): GameState {
  switch (slot.type) {
    case 'token/moved':
      return writeToken(state, slot, source as GameEventOf<'token/moved'> | null);
    case 'counter/named': {
      const { seat, counter } = slot.payload;
      const name = cleanCounterName((source as GameEventOf<'counter/named'> | null)?.payload.name);
      return updateSeat(state, seat, (s) => {
        const { [counter]: _old, ...rest } = s.customCounters;
        return { ...s, customCounters: name === null ? rest : { ...rest, [counter]: name } };
      });
    }
    case 'player/eliminated':
    case 'player/revived': {
      const out = source?.type === 'player/eliminated' ? knockOut(source) : null;
      return updateSeat(state, slot.payload.seat, (s) => ({ ...s, out }));
    }
  }
}

/** The newest event of `slot`'s slot whose effect is on, or null. */
export function newestActive(
  entries: Readonly<Record<string, LogEntry>>,
  slot: RegisterEvent,
): RegisterEvent | null {
  const key = slotOf(slot);
  let best: RegisterEvent | null = null;
  for (const entry of Object.values(entries)) {
    const e = entry.event;
    if (entry.blockers !== 0 || !isRegisterEvent(e) || slotOf(e) !== key) continue;
    if (best === null || e.seq > best.seq) best = e;
  }
  return best;
}

/** Recomputes `slot`'s slot from the events that are on. */
export function refreshSlot(state: GameState, slot: RegisterEvent): GameState {
  return writeSlot(state, slot, newestActive(state.entries, slot));
}
