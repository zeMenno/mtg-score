import { parseCounterKey } from '../../core/game/counters';
import type { SeatState } from '../../core/game/state';
import type { CounterKey, SeatId } from '../../core/game/types';
import type { TFunction } from '../../i18n';
import { seatName } from './seatText';

/** A commander's name, or "Commander" / "Partner" when it has none. */
export function commanderName(
  seat: Pick<SeatState, 'commanders'>,
  commanderIdx: number,
  t: TFunction,
): string {
  const name = seat.commanders[commanderIdx]?.name ?? '';
  if (name !== '') return name;
  return t(commanderIdx === 0 ? 'cmdr.default' : 'cmdr.partner');
}

/** "Anna's Krenko": whose commander it is. */
export function commanderOf(
  seats: readonly SeatState[],
  seat: SeatId,
  commanderIdx: number,
  t: TFunction,
): string {
  const owner = seats.find((s) => s.id === seat);
  if (owner === undefined) return '';
  return t('cmdr.of', {
    name: seatName(owner, t),
    commander: commanderName(owner, commanderIdx, t),
  });
}

/** Display name of a counter ("Poison", "Blue mana", a custom name, "Commander tax"). */
export function counterLabel(counter: CounterKey, customName: string | null, t: TFunction): string {
  const parsed = parseCounterKey(counter);
  switch (parsed?.kind) {
    case 'basic':
      return t(`counter.${parsed.counter}`);
    case 'mana':
      return t(`mana.${parsed.color}`);
    case 'tax':
      return t('counters.tax');
    default:
      return customName ?? '';
  }
}
