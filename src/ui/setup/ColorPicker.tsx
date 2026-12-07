import type { SeatColorId } from '../../core/game/types';
import { useT } from '../../i18n';
import { colorLabelKey } from '../board/seatText';
import { SeatShapeIcon } from '../components/SeatShapeIcon';
import { SEAT_COLORS, seatColorVar } from '../theme/seats';

/** A row of seat colours (each with its shape) as a radio group. */
export function ColorPicker({
  value,
  onChange,
  label,
  testIdPrefix,
  allowNone = false,
  noneLabel,
}: {
  value: SeatColorId | null;
  onChange: (color: SeatColorId | null) => void;
  label: string;
  testIdPrefix: string;
  allowNone?: boolean;
  noneLabel?: string;
}) {
  const t = useT();
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="flex flex-wrap gap-1.5"
      data-testid={`${testIdPrefix}palette`}
    >
      {allowNone && (
        <button
          type="button"
          role="radio"
          aria-checked={value === null}
          onClick={() => onChange(null)}
          className="inline-flex min-h-tap items-center rounded-full border-2 border-line px-3 text-sm aria-checked:border-ink"
          data-testid={`${testIdPrefix}color-none`}
        >
          {noneLabel}
        </button>
      )}
      {SEAT_COLORS.map((c) => (
        <button
          key={c.id}
          type="button"
          role="radio"
          aria-checked={value === c.id}
          aria-label={t(colorLabelKey(c.id))}
          title={t(colorLabelKey(c.id))}
          onClick={() => onChange(c.id)}
          className="inline-flex size-11 items-center justify-center rounded-full border-2 border-transparent bg-raised aria-checked:border-ink"
          data-testid={`${testIdPrefix}color-${c.id}`}
        >
          <SeatShapeIcon shape={c.shape} color={seatColorVar(c.index)} size={24} />
        </button>
      ))}
    </div>
  );
}
