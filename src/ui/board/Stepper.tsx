import type { ReactNode } from 'react';
import { useT } from '../../i18n';
import { Icon } from '../components/Icon';
import { formatDelta } from './seatText';

const stepButton =
  'inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-raised text-ink hover:bg-line disabled:opacity-30';

type StepperProps = {
  label: ReactNode;
  /** Plain-text label for the buttons' accessible names. */
  labelText: string;
  /** Committed value. */
  value: number;
  /** Change not applied yet (shown as a badge and added to the value). */
  pending?: number;
  step?: number;
  min?: number;
  max?: number;
  onChange: (delta: number) => void;
  testId: string;
  /** Extra line under the label (e.g. a life preview). */
  hint?: ReactNode;
  children?: ReactNode;
};

/** A labelled value with − and + buttons (≥ 44 px), used for every counter-like number. */
export function Stepper({
  label,
  labelText,
  value,
  pending = 0,
  step = 1,
  min = 0,
  max = Number.POSITIVE_INFINITY,
  onChange,
  testId,
  hint,
  children,
}: StepperProps) {
  const t = useT();
  const shown = value + pending;
  return (
    <div className="flex items-center gap-2 rounded-xl bg-canvas/60 px-3 py-1" data-testid={testId}>
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{label}</div>
        {hint !== undefined && <div className="text-xs text-ink-muted">{hint}</div>}
      </div>
      {children}
      <button
        type="button"
        className={stepButton}
        onClick={() => onChange(-step)}
        disabled={shown - step < min}
        aria-label={t('panel.less', { label: labelText })}
        data-testid={`${testId}-minus`}
      >
        <Icon name="minus" />
      </button>
      <span className="relative w-12 text-center text-xl font-bold tabular-nums">
        <span data-testid={`${testId}-value`}>{shown}</span>
        {pending !== 0 && (
          <span
            className={`absolute -top-2 -right-2 rounded-full px-1 text-xs ${pending < 0 ? 'bg-danger' : 'bg-success'} text-canvas`}
            data-testid={`${testId}-pending`}
          >
            {formatDelta(pending)}
          </span>
        )}
      </span>
      <button
        type="button"
        className={stepButton}
        onClick={() => onChange(step)}
        disabled={shown + step > max}
        aria-label={t('panel.more', { label: labelText })}
        data-testid={`${testId}-plus`}
      >
        <Icon name="plus" />
      </button>
    </div>
  );
}
