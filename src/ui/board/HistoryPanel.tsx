import { useMemo, useState } from 'react';
import { buildHistory } from '../../core/game/history';
import { useT } from '../../i18n';
import { useBoard } from './gameStore';
import { Dialog } from '../components/Dialog';
import { buttonClass } from '../components/styles';
import { historyText } from './historyText';

const timeFormat = new Map<string, Intl.DateTimeFormat>();
function formatTime(at: number, locale: string): string {
  let format = timeFormat.get(locale);
  if (format === undefined) {
    format = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });
    timeFormat.set(locale, format);
  }
  return format.format(at);
}

/**
 * The full log in plain language, newest first. Tapping a line offers to undo it (or redo an
 * undo); nothing is deleted, every change stays in the log.
 */
export function HistoryPanel({ onClose }: { onClose: () => void }) {
  const t = useT();
  const events = useBoard((s) => s.events);
  const seats = useBoard((s) => s.game.seats);
  const revert = useBoard((s) => s.revert);
  const [asking, setAsking] = useState<string | null>(null);
  const items = useMemo(() => buildHistory(events), [events]);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const locale = document.documentElement.lang || 'en';

  return (
    <Dialog
      title={t('history.title')}
      onClose={onClose}
      closeLabel={t('history.close')}
      testId="history-panel"
      closeTestId="history-close"
      wide
    >
      {items.length <= 1 && (
        <p className="mb-3 text-ink-muted" data-testid="history-empty">
          {t('history.empty')}
        </p>
      )}
      <ol className="flex flex-col gap-1" data-testid="history-list">
        {[...items].reverse().map((item) => {
          const text = historyText(item, byId, seats, t);
          const redo = item.kind === 'revert';
          const open = asking === item.id;
          return (
            <li
              key={item.id}
              data-testid="history-entry"
              data-seq={item.seq}
              data-kind={item.kind}
              data-active={item.active}
              className="rounded-xl"
            >
              <button
                type="button"
                disabled={!item.revertible}
                aria-expanded={item.revertible ? open : undefined}
                onClick={() => setAsking(open ? null : item.id)}
                className="flex min-h-tap w-full items-center gap-3 rounded-xl px-3 py-2 text-left enabled:hover:bg-raised disabled:cursor-default"
              >
                <span className="flex w-16 shrink-0 flex-col text-sm text-ink-muted tabular-nums">
                  <span data-testid="history-entry-turn">
                    {t('history.turnPrefix', { turn: item.turn })} ·
                  </span>
                  <span>{formatTime(item.at, locale)}</span>
                </span>
                <span
                  className={`flex-1 ${item.active ? '' : 'text-ink-muted line-through'}`}
                  data-testid="history-entry-text"
                >
                  {text}
                </span>
                {item.byHost && (
                  <span
                    className="rounded-full bg-raised px-2 py-0.5 text-xs text-warning"
                    data-testid="history-entry-byhost"
                  >
                    {t('history.byHost')}
                  </span>
                )}
                {!item.active && (
                  <span
                    className="rounded-full bg-raised px-2 py-0.5 text-xs text-ink-muted"
                    data-testid="history-entry-undone"
                  >
                    {t('history.undone')}
                  </span>
                )}
              </button>
              {open && (
                <div
                  className="mx-3 mb-2 flex flex-wrap items-center gap-2 rounded-xl bg-raised p-3"
                  data-testid="history-confirm"
                >
                  <p className="flex-1 text-sm">
                    {t(redo ? 'history.askRedo' : 'history.askUndo')}
                  </p>
                  <button
                    type="button"
                    className={buttonClass.secondary}
                    onClick={() => setAsking(null)}
                    data-testid="history-confirm-cancel"
                  >
                    {t('history.keep')}
                  </button>
                  <button
                    type="button"
                    className={`${buttonClass.primary} text-base`}
                    onClick={() => {
                      revert(item.id);
                      setAsking(null);
                    }}
                    data-testid="history-confirm-revert"
                  >
                    {t(redo ? 'history.confirmRedo' : 'history.confirmUndo')}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </Dialog>
  );
}
