import type { SeatState } from '../../core/game/state';
import type { SeatColorId, SeatId } from '../../core/game/types';
import type { MessageKey, TFunction } from '../../i18n';
import { SEAT_COLORS, type SeatColor } from '../theme/seats';

/** The seat's name, or "Player n" in the current language when it has none. */
export function seatName(seat: Pick<SeatState, 'id' | 'name'>, t: TFunction): string {
  return seat.name === '' ? t('seat.defaultName', { n: seat.id }) : seat.name;
}

export function nameOf(seats: readonly SeatState[], id: SeatId | null, t: TFunction): string {
  const seat = seats.find((s) => s.id === id);
  return seat === undefined ? '' : seatName(seat, t);
}

const MINUS = '−';

/** "+3", "−7" (true minus sign), "0". */
export function formatDelta(delta: number): string {
  if (delta > 0) return `+${delta}`;
  if (delta < 0) return `${MINUS}${Math.abs(delta)}`;
  return '0';
}

export function seatColor(id: SeatColorId | null, fallbackIndex = 1): SeatColor {
  return (
    SEAT_COLORS.find((c) => c.id === id) ??
    (SEAT_COLORS[(fallbackIndex - 1) % SEAT_COLORS.length] as SeatColor)
  );
}

export function colorLabelKey(id: SeatColorId): MessageKey {
  return `color.${id}`;
}

/** Test id fragment for a counter key (`mana:W` → `mana-W`). */
export function counterTestId(counter: string): string {
  return counter.replace(':', '-');
}
