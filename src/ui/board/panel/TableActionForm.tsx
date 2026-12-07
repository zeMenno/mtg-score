import { useState } from 'react';
import { tableActionDraft } from '../../../core/game/drafts';
import type { EventDraftOf } from '../../../core/game/log';
import { isAlive, type GameState, type SeatState } from '../../../core/game/state';
import { casterMayBeTarget, expandTableAction } from '../../../core/game/tableAction';
import {
  MAX_LIFE_DELTA,
  TABLE_ACTION_KINDS,
  TABLE_ACTOR,
  type SeatId,
  type TableActionKind,
} from '../../../core/game/types';
import { useT } from '../../../i18n';
import { buttonClass } from '../../components/styles';
import { nameOf, seatName } from '../seatText';
import { Stepper } from '../Stepper';

const choice =
  'inline-flex min-h-tap items-center justify-center rounded-xl border-2 border-line bg-raised px-3 text-sm font-semibold aria-checked:border-accent aria-checked:bg-accent aria-checked:text-accent-ink';

type Props = {
  game: GameState;
  seat: SeatState;
  onApply: (draft: EventDraftOf<'table/action'>) => void;
};

/**
 * Each opponent loses X, drain X, lifelink damage and group damage, cast by this seat. Each is one
 * event (and one undo); a preview shows every life total it changes.
 */
export function TableActionForm({ game, seat, onApply }: Props) {
  const t = useT();
  const [kind, setKind] = useState<TableActionKind>('eachOpponent');
  const [amount, setAmount] = useState(1);
  const [chosen, setChosen] = useState<readonly SeatId[]>([]);
  const picksTargets = kind === 'lifelink' || kind === 'group';
  const candidates = game.seats.filter(
    (s) => isAlive(s) && (s.id !== seat.id || casterMayBeTarget(kind)),
  );
  const draft = tableActionDraft(game, kind, seat.id, amount, chosen, TABLE_ACTOR);
  const changes = expandTableAction(game, draft.payload);
  const preview = changes
    .map((c) => `${nameOf(game.seats, c.seat, t)} ${seatLife(game, c.seat) + c.delta}`)
    .join(', ');

  const toggle = (id: SeatId) =>
    setChosen((list) => (list.includes(id) ? list.filter((s) => s !== id) : [...list, id]));

  return (
    <section className="flex flex-col gap-2 border-t border-line pt-3" data-testid="action-form">
      <h3 className="font-semibold">{t('action.title')}</h3>
      <div role="radiogroup" aria-label={t('action.title')} className="grid grid-cols-2 gap-2">
        {TABLE_ACTION_KINDS.map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={kind === k}
            className={choice}
            onClick={() => setKind(k)}
            data-testid={`action-kind-${k}`}
          >
            {t(`action.${k}`)}
          </button>
        ))}
      </div>
      <Stepper
        label={t('action.amount')}
        labelText={t('action.amount')}
        value={amount}
        min={1}
        max={MAX_LIFE_DELTA}
        onChange={(delta) => setAmount((a) => a + delta)}
        testId="action-amount"
      />
      {picksTargets && (
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-sm text-ink-muted">{t('action.targets')}</legend>
          {candidates.map((s) => (
            <label
              key={s.id}
              className="flex min-h-tap cursor-pointer items-center gap-3 rounded-xl bg-raised px-3"
            >
              <input
                type="checkbox"
                className="size-5 accent-[var(--color-accent)]"
                checked={chosen.includes(s.id)}
                onChange={() => toggle(s.id)}
                data-testid={`action-target-${s.id}`}
              />
              <span>{seatName(s, t)}</span>
            </label>
          ))}
        </fieldset>
      )}
      <p className="text-sm text-ink-muted" data-testid="action-preview">
        {changes.length === 0 ? t('action.noTargets') : t('action.preview', { lives: preview })}
      </p>
      <button
        type="button"
        className={buttonClass.primary}
        disabled={changes.length === 0}
        onClick={() => {
          onApply(draft);
          setChosen([]);
        }}
        data-testid="action-do"
      >
        {t('action.do')}
      </button>
    </section>
  );
}

function seatLife(game: GameState, id: SeatId): number {
  return game.seats.find((s) => s.id === id)?.life ?? 0;
}
