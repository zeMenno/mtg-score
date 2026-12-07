import type { HistoryItem } from '../../core/game/history';
import type { SeatState } from '../../core/game/state';
import type { TFunction } from '../../i18n';
import { nameOf } from './seatText';

type Base = Extract<HistoryItem, { kind: 'life' | 'ended' }>;

function baseText(item: Base, seats: readonly SeatState[], t: TFunction): string {
  if (item.kind === 'life') {
    const params = {
      name: nameOf(seats, item.seat, t),
      count: Math.abs(item.delta),
      life: item.lifeAfter,
    };
    return item.delta < 0 ? t('history.lost', params) : t('history.gained', params);
  }
  if (item.reason === 'abandoned') return t('history.abandoned');
  if (item.winner === null) return t('history.ended');
  const name = nameOf(seats, item.winner, t);
  return item.reason === 'lastStanding'
    ? t('history.lastStanding', { name })
    : t('history.endedWinner', { name });
}

/** One plain-language history line, e.g. "Anna lost 3 life (now 37)" or "Undid: …". */
export function historyText(
  item: HistoryItem,
  all: ReadonlyMap<string, HistoryItem>,
  seats: readonly SeatState[],
  t: TFunction,
): string {
  switch (item.kind) {
    case 'started':
      return t('history.started', { count: item.seatCount, life: item.startingLife });
    case 'life':
    case 'ended':
      return baseText(item, seats, t);
    case 'revert': {
      const base = all.get(item.baseId) as Base;
      const text =
        base.kind === 'life'
          ? baseText({ ...base, lifeAfter: item.lifeAfter ?? base.lifeAfter }, seats, t)
          : baseText(base, seats, t);
      return t(item.redo ? 'history.redid' : 'history.undid', { text });
    }
  }
}
