/**
 * Counter keys: which counters exist on a seat and how they are spelled in events.
 */
import { commanderCount, type SeatState } from './state';
import {
  BASIC_COUNTERS,
  MANA_COLORS,
  MAX_COUNTER_NAME_LENGTH,
  type BasicCounter,
  type CounterKey,
  type CustomCounterKey,
  type ManaColor,
} from './types';

export type CounterKind =
  | { kind: 'basic'; counter: BasicCounter }
  | { kind: 'mana'; color: ManaColor }
  | { kind: 'tax'; commanderIdx: number }
  | { kind: 'custom'; id: string };

const CUSTOM_ID = /^[A-Za-z0-9_-]{1,40}$/;

export function taxKey(commanderIdx: number): CounterKey {
  return `tax:${commanderIdx}`;
}

export function manaKey(color: ManaColor): CounterKey {
  return `mana:${color}`;
}

export function customKey(id: string): CustomCounterKey {
  return `custom:${id}`;
}

/** Parses a counter key; null when it is not a well-formed key. */
export function parseCounterKey(key: unknown): CounterKind | null {
  if (typeof key !== 'string') return null;
  if ((BASIC_COUNTERS as readonly string[]).includes(key)) {
    return { kind: 'basic', counter: key as BasicCounter };
  }
  const colon = key.indexOf(':');
  const prefix = key.slice(0, colon);
  const rest = key.slice(colon + 1);
  if (prefix === 'mana' && (MANA_COLORS as readonly string[]).includes(rest)) {
    return { kind: 'mana', color: rest as ManaColor };
  }
  if (prefix === 'tax' && /^[0-9]$/.test(rest)) return { kind: 'tax', commanderIdx: Number(rest) };
  if (prefix === 'custom' && CUSTOM_ID.test(rest)) return { kind: 'custom', id: rest };
  return null;
}

export function isCustomKey(key: unknown): key is CustomCounterKey {
  return parseCounterKey(key)?.kind === 'custom';
}

/** Whether `seat` has the counter `key` now (tax per commander, custom counters once named). */
export function seatHasCounter(seat: SeatState, key: unknown): boolean {
  const parsed = parseCounterKey(key);
  if (parsed === null) return false;
  switch (parsed.kind) {
    case 'basic':
    case 'mana':
      return true;
    case 'tax':
      return parsed.commanderIdx < commanderCount(seat);
    case 'custom':
      return seat.customCounters[key as string] !== undefined;
  }
}

/** A trimmed custom counter name, or null when it is empty or too long. */
export function cleanCounterName(name: unknown): string | null {
  if (typeof name !== 'string') return null;
  const trimmed = name.trim();
  return trimmed === '' || trimmed.length > MAX_COUNTER_NAME_LENGTH ? null : trimmed;
}
