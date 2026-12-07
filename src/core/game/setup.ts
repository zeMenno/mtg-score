/**
 * New-game setup: validating the starting life and turning a setup form into the opening events
 * (`game/created`, one `seat/configured` per seat, `game/started`).
 */
import type { EventDraft } from './log';
import {
  MAX_NAME_LENGTH,
  MAX_SEATS,
  MAX_STARTING_LIFE,
  MIN_SEATS,
  MIN_STARTING_LIFE,
  SEAT_COLOR_IDS,
  TABLE_ACTOR,
  type SeatColorId,
} from './types';

export const STARTING_LIFE_PRESETS = [20, 30, 40] as const;
export const DEFAULT_STARTING_LIFE = 40;
export const DEFAULT_SEAT_COUNT = 4;

export type StartingLifeError = 'empty' | 'notNumber' | 'tooLow' | 'tooHigh';
export type ParseResult = { ok: true; value: number } | { ok: false; error: StartingLifeError };

/** Parses a custom starting life typed by the user (whole numbers 1–999). */
export function parseStartingLife(input: string): ParseResult {
  const text = input.trim();
  if (text === '') return { ok: false, error: 'empty' };
  if (!/^[-+]?\d+$/.test(text)) return { ok: false, error: 'notNumber' };
  const value = Number(text);
  if (value < MIN_STARTING_LIFE) return { ok: false, error: 'tooLow' };
  if (value > MAX_STARTING_LIFE) return { ok: false, error: 'tooHigh' };
  return { ok: true, value };
}

export type SeatSetup = { name: string; color: SeatColorId; rosterId?: string };
export type GameSetup = { startingLife: number; seats: readonly SeatSetup[] };

/** Trims a name and cuts it to the maximum length. */
export function cleanName(name: string): string {
  return name.trim().slice(0, MAX_NAME_LENGTH).trim();
}

/** Default colours: seat n gets the n-th colour. */
export function defaultColors(count: number): SeatColorId[] {
  return SEAT_COLOR_IDS.slice(0, Math.max(0, Math.min(count, MAX_SEATS)));
}

/**
 * Gives `seat` the colour `color`; a seat that already had it gets this seat's old colour, so
 * colours stay unique.
 */
export function assignColor(
  colors: readonly SeatColorId[],
  seat: number,
  color: SeatColorId,
): SeatColorId[] {
  const next = [...colors];
  const previous = next[seat];
  const holder = next.indexOf(color);
  if (previous === undefined) return next;
  if (holder !== -1 && holder !== seat) next[holder] = previous;
  next[seat] = color;
  return next;
}

export function isValidSetup(setup: GameSetup): boolean {
  return (
    Number.isInteger(setup.startingLife) &&
    setup.startingLife >= MIN_STARTING_LIFE &&
    setup.startingLife <= MAX_STARTING_LIFE &&
    setup.seats.length >= MIN_SEATS &&
    setup.seats.length <= MAX_SEATS
  );
}

/** The events that create and start a game for this setup (all by the table device). */
export function setupDrafts(setup: GameSetup): EventDraft[] {
  const drafts: EventDraft[] = [
    {
      type: 'game/created',
      actor: TABLE_ACTOR,
      payload: { startingLife: setup.startingLife, seatCount: setup.seats.length },
    },
  ];
  setup.seats.forEach((seat, i) => {
    drafts.push({
      type: 'seat/configured',
      actor: TABLE_ACTOR,
      payload: {
        seat: i + 1,
        name: cleanName(seat.name),
        color: seat.color,
        ...(seat.rosterId === undefined ? {} : { rosterId: seat.rosterId }),
      },
    });
  });
  drafts.push({ type: 'game/started', actor: TABLE_ACTOR, payload: {} });
  return drafts;
}
