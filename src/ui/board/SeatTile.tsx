import type { ReactNode } from 'react';
import type { SeatState } from '../../core/game/state';
import { facingEdge, type Rect } from '../../core/table/layout';
import { useT } from '../../i18n';
import { SeatShapeIcon } from '../components/SeatShapeIcon';
import { seatColorVar } from '../theme/seats';
import { formatDelta, seatColor, seatName } from './seatText';
import { useLifeGestures } from './useLifeGestures';

type SeatTileProps = {
  seat: SeatState;
  rotation: number;
  /** The seat's own box in px (before rotation). */
  box: Rect;
  /** Life to show: committed plus pending input. */
  life: number;
  pending: number | null;
  /** Life input enabled (game running, not arranging seats). */
  interactive: boolean;
  onDelta: (delta: number) => void;
  /** Table editor controls, drawn on top while arranging seats. */
  children?: ReactNode;
};

/**
 * One player's area on the shared board, rotated to face its player. The left half lowers life,
 * the right half raises it; swipes and the wheel work anywhere on the seat.
 */
export function SeatTile({
  seat,
  rotation,
  box,
  life,
  pending,
  interactive,
  onDelta,
  children,
}: SeatTileProps) {
  const t = useT();
  const name = seatName(seat, t);
  const color = seatColor(seat.color, seat.id);
  const colorVar = seatColorVar(color.index);
  const gestures = useLifeGestures({ rotation, enabled: interactive, onDelta });
  const id = seat.id;

  return (
    <section
      data-testid={`seat-${id}`}
      data-rotation={rotation}
      data-facing={facingEdge(rotation)}
      data-color={color.id}
      aria-label={t('board.seat', { name, life })}
      className="absolute touch-none select-none [-webkit-touch-callout:none]"
      style={{
        left: box.left,
        top: box.top,
        width: box.width,
        height: box.height,
        transform: `rotate(${rotation}deg)`,
      }}
      onPointerDown={gestures.onPointerDown}
      onPointerMove={gestures.onPointerMove}
      onPointerUp={gestures.onPointerUp}
      onPointerCancel={gestures.onPointerCancel}
      onWheel={gestures.onWheel}
      onContextMenu={gestures.onContextMenu}
    >
      <div
        className="relative h-full w-full overflow-hidden rounded-seat border-2 [container-type:size]"
        style={{
          borderColor: colorVar,
          background: `color-mix(in oklab, ${colorVar} 16%, var(--color-surface))`,
        }}
      >
        <button
          type="button"
          data-zone="minus"
          data-testid={`seat-${id}-minus`}
          aria-label={t('board.lose', { name })}
          disabled={!interactive}
          onClick={gestures.onButtonClick('minus')}
          onKeyDown={gestures.onButtonKeyDown}
          className="absolute inset-y-0 left-0 flex w-1/2 items-center justify-start pl-[5cqw] text-ink-muted outline-offset-[-4px] active:bg-black/15 disabled:cursor-default"
        >
          <span aria-hidden="true" className="text-[clamp(1.5rem,min(20cqh,12cqw),4rem)] font-bold">
            {'−'}
          </span>
        </button>
        <button
          type="button"
          data-zone="plus"
          data-testid={`seat-${id}-plus`}
          aria-label={t('board.gain', { name })}
          disabled={!interactive}
          onClick={gestures.onButtonClick('plus')}
          onKeyDown={gestures.onButtonKeyDown}
          className="absolute inset-y-0 right-0 flex w-1/2 items-center justify-end pr-[5cqw] text-ink-muted outline-offset-[-4px] active:bg-white/10 disabled:cursor-default"
        >
          <span aria-hidden="true" className="text-[clamp(1.5rem,min(20cqh,12cqw),4rem)] font-bold">
            +
          </span>
        </button>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-[2cqh] px-[16cqw]">
          <p
            className="flex max-w-full items-center gap-2 text-[clamp(0.95rem,min(9cqh,6cqw),1.75rem)] font-semibold"
            style={{ color: colorVar }}
          >
            <SeatShapeIcon shape={color.shape} color={colorVar} size={18} />
            <span className="truncate" data-testid={`seat-${id}-name`}>
              {name}
            </span>
          </p>
          <div className="relative">
            <p
              data-testid={`seat-${id}-life`}
              className="text-[clamp(2.25rem,min(44cqh,30cqw),12rem)] leading-none font-extrabold tabular-nums"
            >
              {life}
            </p>
            {pending !== null && pending !== 0 && (
              <p
                data-testid={`seat-${id}-pending`}
                aria-label={t('board.pending', { delta: formatDelta(pending) })}
                className={`absolute top-0 left-full ml-[2cqw] -translate-y-1/3 rounded-full px-[0.5em] py-[0.1em] text-[clamp(0.9rem,min(11cqh,7cqw),2.5rem)] font-bold tabular-nums shadow-lg ${pending < 0 ? 'bg-danger text-canvas' : 'bg-success text-canvas'}`}
              >
                {formatDelta(pending)}
              </p>
            )}
          </div>
        </div>
        {children}
      </div>
    </section>
  );
}
