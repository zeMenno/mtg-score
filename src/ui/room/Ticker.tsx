import { useMemo } from 'react';
import { buildHistory } from '../../core/game/history';
import type { GameEvent } from '../../core/game/types';
import type { SeatState } from '../../core/game/state';
import { useT } from '../../i18n';
import { historyText } from '../board/historyText';

/** The last few changes in plain language, newest first ("Turn 6 · Anna lost 3 life …"). */
export function Ticker({
  events,
  seats,
  count = 5,
  testId = 'ticker',
}: {
  events: readonly GameEvent[];
  seats: readonly SeatState[];
  count?: number;
  testId?: string;
}) {
  const t = useT();
  const items = useMemo(() => buildHistory(events), [events]);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const last = items.slice(-count).reverse();
  return (
    <ol className="flex flex-col gap-1" aria-live="polite" data-testid={testId}>
      {last.map((item) => (
        <li
          key={item.id}
          className={`truncate rounded-lg bg-raised px-3 py-1 ${item.active ? '' : 'text-ink-muted line-through'}`}
          data-testid={`${testId}-item`}
          data-seq={item.seq}
        >
          <span className="text-ink-muted">{t('history.turnPrefix', { turn: item.turn })} · </span>
          {historyText(item, byId, seats, t)}
          {item.byHost && (
            <span className="ml-2 text-xs text-warning">({t('history.byHost')})</span>
          )}
        </li>
      ))}
    </ol>
  );
}
