import { useState } from 'react';
import { eliminateDraft } from '../../../core/game/drafts';
import type { EventDraft } from '../../../core/game/log';
import { getSeat } from '../../../core/game/state';
import { TABLE_ACTOR, type SeatId } from '../../../core/game/types';
import { useT } from '../../../i18n';
import { useGame } from '../../../store/game';
import { Dialog } from '../../components/Dialog';
import { buttonClass } from '../../components/styles';
import { seatName } from '../seatText';
import { AttackTab } from './AttackTab';
import { CountersTab } from './CountersTab';
import { DamageTab } from './DamageTab';
import { addPending, dropPending, pendingDrafts, type PanelPending } from './pending';
import { TokensTab } from './TokensTab';

const TABS = ['damage', 'attack', 'counters', 'tokens'] as const;
type Tab = (typeof TABS)[number];

const tabClass =
  'inline-flex min-h-tap flex-1 items-center justify-center rounded-xl px-2 text-sm font-semibold aria-selected:bg-accent aria-selected:text-accent-ink';

/**
 * A seat's panel on the shared board, turned to face that player: commander damage taken
 * (defender side), attacking and table actions (attacker side), counters and tax, and tokens.
 * Number changes collect until Apply (or closing the panel) so they become one event each.
 */
export function SeatPanel({
  seat: id,
  rotation,
  onClose,
}: {
  seat: SeatId;
  rotation: number;
  onClose: () => void;
}) {
  const t = useT();
  const game = useGame((s) => s.game);
  const apply = useGame((s) => s.apply);
  const [tab, setTab] = useState<Tab>('damage');
  const [pending, setPending] = useState<PanelPending>({});
  const [error, setError] = useState(false);
  const [conceding, setConceding] = useState(false);
  const seat = getSeat(game, id);
  if (seat === undefined) return null;
  const name = seatName(seat, t);
  const count = Object.keys(pending).length;

  const run = (drafts: readonly EventDraft[]): boolean => {
    const ok = apply([...pendingDrafts(pending), ...drafts]);
    setError(!ok);
    if (ok) setPending({});
    return ok;
  };
  const change = (key: string, delta: number) => setPending((p) => addPending(p, key, delta));
  const close = () => {
    if (count === 0 || run([])) onClose();
  };

  return (
    <Dialog
      title={name}
      onClose={close}
      closeLabel={t('panel.close')}
      testId="seat-panel"
      closeTestId="panel-close"
      rotation={rotation}
      wide
    >
      <div className="flex flex-col gap-4" data-seat={id}>
        <div
          role="tablist"
          aria-label={t('panel.tabs')}
          className="flex gap-1 rounded-2xl bg-raised p-1"
        >
          {TABS.map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={tab === name}
              className={tabClass}
              onClick={() => setTab(name)}
              data-testid={`panel-tab-${name}`}
            >
              {t(`panel.tab.${name}`)}
            </button>
          ))}
        </div>
        <div role="tabpanel" data-testid={`panel-${tab}`}>
          {tab === 'damage' && (
            <DamageTab game={game} seat={seat} pending={pending} onChange={change} />
          )}
          {tab === 'attack' && (
            <AttackTab
              game={game}
              seat={seat}
              pending={pending}
              onChange={change}
              onAction={(draft) => run([draft])}
            />
          )}
          {tab === 'counters' && (
            <CountersTab
              seat={seat}
              pending={pending}
              onChange={change}
              onApply={run}
              onRemoved={(key) => setPending((p) => dropPending(p, key))}
            />
          )}
          {tab === 'tokens' && <TokensTab game={game} seat={seat} onApply={run} />}
        </div>
        {error && (
          <p role="alert" className="text-sm text-danger" data-testid="panel-error">
            {t('panel.rejected')}
          </p>
        )}
        <div className="sticky bottom-0 flex flex-wrap items-center gap-2 border-t border-line bg-surface pt-3">
          {conceding ? (
            <div
              className="flex w-full flex-wrap items-center gap-2"
              data-testid="panel-concede-ask"
            >
              <p className="flex-1 font-semibold">{t('panel.concedeAsk', { name })}</p>
              <button
                type="button"
                className={buttonClass.secondary}
                onClick={() => setConceding(false)}
                data-testid="panel-concede-no"
              >
                {t('panel.concedeNo')}
              </button>
              <button
                type="button"
                className={buttonClass.danger}
                onClick={() => {
                  if (run([eliminateDraft(id, 'concede', null, TABLE_ACTOR)])) onClose();
                }}
                data-testid="panel-concede-yes"
              >
                {t('panel.concedeYes')}
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                className={buttonClass.ghost}
                onClick={() => setConceding(true)}
                data-testid="panel-concede"
              >
                {t('panel.concede')}
              </button>
              <span
                className="flex-1 text-sm text-ink-muted"
                data-testid="panel-pending"
                data-count={count}
              >
                {count > 0 ? t('panel.pending', { count }) : ''}
              </span>
              <button
                type="button"
                className={buttonClass.secondary}
                disabled={count === 0}
                onClick={() => {
                  setPending({});
                  setError(false);
                }}
                data-testid="panel-reset"
              >
                {t('panel.reset')}
              </button>
              <button
                type="button"
                className={`${buttonClass.primary} text-base`}
                disabled={count === 0}
                onClick={() => run([])}
                data-testid="panel-apply"
              >
                {t('panel.apply')}
              </button>
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}
