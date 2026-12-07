/**
 * Seat identity: 8 colours chosen to stay distinguishable for normal vision and the three
 * common colour-vision deficiencies (min CIEDE2000 ≥ 12 between any two seats after simulating
 * protanopia, deuteranopia and tritanopia — see seats.test.ts), each with ≥ 4.5:1 contrast on the
 * dark surfaces. Every seat also has a shape, so colour is never the only cue.
 *
 * Keep in sync with `--color-seat-*` in tokens.css (enforced by a unit test).
 */
export type SeatShape =
  'circle' | 'square' | 'triangle' | 'diamond' | 'star' | 'hexagon' | 'cross' | 'heart';

export type SeatColor = {
  /** 1-based index, matches `--color-seat-<n>` and `bg-seat-<n>` utilities. */
  index: number;
  /** Stable id, safe to persist (roster, games). */
  id: 'red' | 'orange' | 'yellow' | 'green' | 'sky' | 'violet' | 'magenta' | 'silver';
  hex: `#${string}`;
  shape: SeatShape;
};

export const SEAT_COLORS = [
  { index: 1, id: 'red', hex: '#FF144F', shape: 'circle' },
  { index: 2, id: 'sky', hex: '#52CEFF', shape: 'square' },
  { index: 3, id: 'yellow', hex: '#FFF170', shape: 'triangle' },
  { index: 4, id: 'violet', hex: '#A570FF', shape: 'diamond' },
  { index: 5, id: 'green', hex: '#2BAB7E', shape: 'star' },
  { index: 6, id: 'orange', hex: '#F59B00', shape: 'hexagon' },
  { index: 7, id: 'magenta', hex: '#F500B8', shape: 'cross' },
  { index: 8, id: 'silver', hex: '#D5D7DD', shape: 'heart' },
] as const satisfies readonly SeatColor[];

export const MAX_SEATS = SEAT_COLORS.length;

/** The CSS custom property holding a seat's colour, e.g. `var(--color-seat-3)`. */
export function seatColorVar(index: number): string {
  return `var(--color-seat-${index})`;
}
