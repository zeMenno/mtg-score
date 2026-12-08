import { parseCounterKey } from '../../core/game/counters';
import type { HistoryItem } from '../../core/game/history';
import type { SeatState } from '../../core/game/state';
import type { CounterKey, EliminationCause, SeatId, TokenMove } from '../../core/game/types';
import type { TFunction } from '../../i18n';
import { commanderName, commanderOf, counterLabel } from './commanderText';
import { formatDelta, nameOf } from './seatText';

type Base = Exclude<HistoryItem, { kind: 'started' | 'revert' }>;

/** "Anna, Bas" for a list of seats. */
function names(seats: readonly SeatState[], ids: readonly SeatId[], t: TFunction): string {
  return ids.map((id) => nameOf(seats, id, t)).join(', ');
}

export function causeText(
  cause: EliminationCause,
  by: SeatId | null,
  seats: readonly SeatState[],
  t: TFunction,
): string {
  if (cause === 'commander' && by !== null) {
    return t('cause.commanderBy', { name: nameOf(seats, by, t) });
  }
  return t(`cause.${cause}`);
}

function tokenText(move: TokenMove, seats: readonly SeatState[], t: TFunction): string {
  switch (move.token) {
    case 'monarch':
    case 'initiative':
      return move.to === null
        ? t(move.token === 'monarch' ? 'history.monarchGone' : 'history.initiativeGone')
        : t(`history.${move.token}`, { name: nameOf(seats, move.to, t) });
    case 'dayNight':
      return t(move.to === 'day' ? 'history.day' : 'history.night');
    case 'citysBlessing':
      return t(move.to ? 'history.blessing' : 'history.blessingRemoved', {
        name: nameOf(seats, move.seat, t),
      });
    case 'speed':
      return t('history.speed', {
        name: nameOf(seats, move.seat, t),
        from: move.from,
        to: move.to,
      });
  }
}

function counterText(
  seats: readonly SeatState[],
  seat: SeatId,
  counter: CounterKey,
  customName: string | null,
  t: TFunction,
): string {
  const parsed = parseCounterKey(counter);
  if (parsed?.kind === 'tax') {
    const owner = seats.find((s) => s.id === seat);
    const commander = owner === undefined ? '' : commanderName(owner, parsed.commanderIdx, t);
    return t('counter.tax', { commander });
  }
  return counterLabel(counter, customName, t);
}

/**
 * The plain-language text of a change. `totals` adds the numbers right after it ("now …"); undo
 * lines leave them out for changes other than plain life changes, since they would be stale.
 */
function baseText(item: Base, seats: readonly SeatState[], t: TFunction, totals: boolean): string {
  switch (item.kind) {
    case 'life': {
      const params = {
        name: nameOf(seats, item.seat, t),
        count: Math.abs(item.delta),
        life: item.lifeAfter,
      };
      return item.delta < 0 ? t('history.lost', params) : t('history.gained', params);
    }
    case 'ended': {
      if (item.reason === 'abandoned') return t('history.abandoned');
      if (item.winner === null) return t('history.ended');
      const name = nameOf(seats, item.winner, t);
      return item.reason === 'lastStanding'
        ? t('history.lastStanding', { name })
        : t('history.endedWinner', { name });
    }
    case 'cmdr': {
      const params = {
        source: commanderOf(seats, item.fromSeat, item.commanderIdx, t),
        name: nameOf(seats, item.target, t),
        count: item.amount,
        delta: formatDelta(-item.amount),
      };
      const text = t(item.amount > 0 ? 'history.cmdr' : 'history.cmdrFix', params);
      return totals
        ? t('history.cmdrTotals', { text, total: item.totalAfter, life: item.lifeAfter })
        : text;
    }
    case 'counter': {
      const text = t('history.counter', {
        name: nameOf(seats, item.seat, t),
        delta: formatDelta(item.delta),
        counter: counterText(seats, item.seat, item.counter, item.name, t),
      });
      return totals ? t('history.counterTotal', { text, value: item.valueAfter }) : text;
    }
    case 'counterName': {
      const name = nameOf(seats, item.seat, t);
      if (item.name === null) {
        return t('history.counterRemoved', { name, counter: item.previous ?? '' });
      }
      return item.previous === null
        ? t('history.counterCreated', { name, counter: item.name })
        : t('history.counterRenamed', { name, counter: item.name, previous: item.previous });
    }
    case 'token':
      return tokenText(item.move, seats, t);
    case 'eliminated':
      return t('history.out', {
        name: nameOf(seats, item.seat, t),
        cause: causeText(item.cause, item.by, seats, t),
        order: item.order,
      });
    case 'revived':
      return t('history.revived', { name: nameOf(seats, item.seat, t) });
    case 'turn':
      return item.extra
        ? t('history.extraTurn', { name: nameOf(seats, item.from, t), turn: item.turnAfter })
        : t('history.turnPassed', {
            name: nameOf(seats, item.from, t),
            next: nameOf(seats, item.to, t),
            turn: item.turnAfter,
          });
    case 'tableAction': {
      const text = t(`history.${item.action}`, {
        name: nameOf(seats, item.from, t),
        count: item.amount,
        gained: item.gained,
        targets: names(seats, item.hit, t),
      });
      if (!totals) return text;
      const lives = item.changes
        .map((c) => `${nameOf(seats, c.seat, t)} ${formatDelta(c.delta)}`)
        .join(', ');
      return t('history.lives', { text, lives });
    }
  }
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
    case 'revert': {
      const base = all.get(item.baseId) as Base;
      const text =
        base.kind === 'life'
          ? baseText({ ...base, lifeAfter: item.lifeAfter ?? base.lifeAfter }, seats, t, true)
          : baseText(base, seats, t, base.kind === 'ended');
      return t(item.redo ? 'history.redid' : 'history.undid', { text });
    }
    default:
      return baseText(item, seats, t, true);
  }
}
