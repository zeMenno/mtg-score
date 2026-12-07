import { useState } from 'react';
import { cleanCounterName, manaKey, taxKey } from '../../../core/game/counters';
import { counterNameDraft } from '../../../core/game/drafts';
import type { EventDraft } from '../../../core/game/log';
import { commanderCount, counterValue, type SeatState } from '../../../core/game/state';
import {
  BASIC_COUNTERS,
  MANA_COLORS,
  MAX_COUNTER_NAME_LENGTH,
  MAX_COUNTER_VALUE,
  MAX_CUSTOM_COUNTERS,
  TABLE_ACTOR,
  type CounterKey,
} from '../../../core/game/types';
import { useT } from '../../../i18n';
import { newId } from '../../../store/ids';
import { Icon } from '../../components/Icon';
import { buttonClass, inputClass } from '../../components/styles';
import { commanderName, counterLabel } from '../commanderText';
import { counterTestId } from '../seatText';
import { Stepper } from '../Stepper';
import { counterKey, type PanelPending } from './pending';

type Props = {
  seat: SeatState;
  pending: PanelPending;
  onChange: (key: string, delta: number) => void;
  /** Applies events right away (creating, renaming, removing custom counters). */
  onApply: (drafts: readonly EventDraft[]) => boolean;
  /** A custom counter was removed: forget its pending change. */
  onRemoved: (key: string) => void;
};

/** Commander tax, the built-in counters, the mana pool and custom named counters. */
export function CountersTab({ seat, pending, onChange, onApply, onRemoved }: Props) {
  const t = useT();
  const row = (counter: CounterKey, label: string, testId: string, step = 1) => {
    const key = counterKey(seat.id, counter);
    return (
      <Stepper
        key={counter}
        label={label}
        labelText={label}
        value={counterValue(seat, counter)}
        pending={pending[key] ?? 0}
        step={step}
        max={MAX_COUNTER_VALUE}
        onChange={(delta) => onChange(key, delta)}
        testId={testId}
      />
    );
  };
  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-1">
        <h3 className="font-semibold">{t('counters.tax')}</h3>
        <p className="text-xs text-ink-muted">{t('counters.taxHelp')}</p>
        {Array.from({ length: commanderCount(seat) }, (_, i) =>
          row(taxKey(i), commanderName(seat, i, t), `panel-tax-${i}`, 2),
        )}
      </section>
      <section className="flex flex-col gap-1">
        <h3 className="font-semibold">{t('counters.basic')}</h3>
        {BASIC_COUNTERS.map((c) => row(c, t(`counter.${c}`), `panel-counter-${c}`))}
      </section>
      <section className="flex flex-col gap-1">
        <h3 className="font-semibold">{t('counters.mana')}</h3>
        {MANA_COLORS.map((c) =>
          row(
            manaKey(c),
            counterLabel(manaKey(c), null, t),
            `panel-counter-${counterTestId(manaKey(c))}`,
          ),
        )}
      </section>
      <CustomCounters
        seat={seat}
        pending={pending}
        onChange={onChange}
        onApply={onApply}
        onRemoved={onRemoved}
      />
    </div>
  );
}

function CustomCounters({ seat, pending, onChange, onApply, onRemoved }: Props) {
  const t = useT();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ key: string; name: string } | null>(null);
  const entries = Object.entries(seat.customCounters) as [CounterKey, string][];
  const full = entries.length >= MAX_CUSTOM_COUNTERS;

  const add = () => {
    const clean = cleanCounterName(name);
    if (clean === null) {
      setError(t('counters.nameError'));
      return;
    }
    if (onApply([counterNameDraft(seat.id, newId(), clean, TABLE_ACTOR)])) {
      setName('');
      setError(null);
    }
  };

  const rename = () => {
    if (renaming === null) return;
    const clean = cleanCounterName(renaming.name);
    if (clean === null) {
      setError(t('counters.nameError'));
      return;
    }
    const id = renaming.key.slice('custom:'.length);
    if (
      clean === seat.customCounters[renaming.key] ||
      onApply([counterNameDraft(seat.id, id, clean, TABLE_ACTOR)])
    ) {
      setRenaming(null);
      setError(null);
    }
  };

  return (
    <section className="flex flex-col gap-1">
      <h3 className="font-semibold">{t('counters.custom')}</h3>
      {entries.map(([key, label]) => {
        const pendingKey = counterKey(seat.id, key);
        const editing = renaming?.key === key;
        return (
          <div
            key={key}
            data-testid="panel-custom-row"
            data-name={label}
            className="flex flex-col gap-1"
          >
            {editing ? (
              <div className="flex items-center gap-2">
                <input
                  className={inputClass}
                  value={renaming.name}
                  maxLength={MAX_COUNTER_NAME_LENGTH}
                  aria-label={t('counters.rename', { counter: label })}
                  onChange={(e) => setRenaming({ key, name: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') rename();
                  }}
                  data-testid="panel-custom-name"
                />
                <button
                  type="button"
                  className={buttonClass.secondary}
                  onClick={() => setRenaming(null)}
                  data-testid="panel-custom-cancel"
                >
                  {t('counters.cancel')}
                </button>
                <button
                  type="button"
                  className={buttonClass.primary}
                  onClick={rename}
                  data-testid="panel-custom-save"
                >
                  {t('counters.save')}
                </button>
              </div>
            ) : (
              <Stepper
                label={label}
                labelText={label}
                value={counterValue(seat, key)}
                pending={pending[pendingKey] ?? 0}
                max={MAX_COUNTER_VALUE}
                onChange={(delta) => onChange(pendingKey, delta)}
                testId={`panel-counter-${counterTestId(key)}`}
              >
                <button
                  type="button"
                  className={buttonClass.icon}
                  aria-label={t('counters.rename', { counter: label })}
                  onClick={() => setRenaming({ key, name: label })}
                  data-testid="panel-custom-rename"
                >
                  <Icon name="edit" />
                </button>
                <button
                  type="button"
                  className={buttonClass.icon}
                  aria-label={t('counters.remove', { counter: label })}
                  onClick={() => {
                    if (
                      onApply([
                        counterNameDraft(seat.id, key.slice('custom:'.length), null, TABLE_ACTOR),
                      ])
                    ) {
                      onRemoved(pendingKey);
                    }
                  }}
                  data-testid="panel-custom-remove"
                >
                  <Icon name="trash" />
                </button>
              </Stepper>
            )}
          </div>
        );
      })}
      {full ? (
        <p className="text-sm text-ink-muted" data-testid="panel-custom-full">
          {t('counters.full')}
        </p>
      ) : (
        <div className="flex items-center gap-2">
          <input
            className={inputClass}
            value={name}
            maxLength={MAX_COUNTER_NAME_LENGTH}
            placeholder={t('counters.newName')}
            aria-label={t('counters.newName')}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') add();
            }}
            data-testid="panel-custom-new"
          />
          <button
            type="button"
            className={buttonClass.secondary}
            onClick={add}
            data-testid="panel-custom-add"
          >
            <Icon name="plus" />
            {t('counters.add')}
          </button>
        </div>
      )}
      {error !== null && (
        <p className="text-sm text-danger" role="alert" data-testid="panel-custom-error">
          {error}
        </p>
      )}
    </section>
  );
}
