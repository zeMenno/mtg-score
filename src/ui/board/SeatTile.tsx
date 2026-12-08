import { useRef, type ReactNode } from 'react';
import { koOrder, type GameState, type SeatState } from '../../core/game/state';
import { facingEdge, type Rect } from '../../core/table/layout';
import { useT } from '../../i18n';
import { LifeValue, SeatFxBack, SeatFxFront } from '../anim/SeatFx';
import { useDefeating, useShake } from '../anim/hooks';
import { useSeatDanger } from '../anim/useSeatDanger';
import { Icon } from '../components/Icon';
import { SeatShapeIcon } from '../components/SeatShapeIcon';
import { seatColorVar } from '../theme/seats';
import { commanderName } from './commanderText';
import { causeText } from './historyText';
import { SeatChips } from './SeatChips';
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
  /** The whole game (tokens, other seats' commanders for the chips). */
  game: GameState;
  /** Opens the seat's panel (commander damage, counters, tokens); absent while arranging. */
  onOpen?: () => void;
  /** Brings a knocked-out seat back. */
  onRevive?: () => void;
  /** The knockout confirm prompt, when the rules engine asks about this seat. */
  prompt?: ReactNode;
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
  game,
  onOpen,
  onRevive,
  prompt,
  children,
}: SeatTileProps) {
  const t = useT();
  const name = seatName(seat, t);
  const color = seatColor(seat.color, seat.id);
  const colorVar = seatColorVar(color.index);
  const out = seat.out;
  const live = interactive && out === null;
  const gestures = useLifeGestures({ rotation, enabled: live, onDelta });
  const id = seat.id;
  const inner = useRef<HTMLDivElement>(null);
  useShake(inner, id);
  const { level, sources } = useSeatDanger(seat, game);
  // Grey only once the defeat has played (its colours would be grey too).
  const defeating = useDefeating(id);
  const grey = out !== null && !defeating;
  // One unnamed commander is not worth a line; partners always show ("Thrasios + Partner").
  const unnamed = seat.commanders.length < 2 && (seat.commanders[0]?.name ?? '') === '';
  const commanders = unnamed
    ? ''
    : seat.commanders.map((_, i) => commanderName(seat, i, t)).join(' + ');

  return (
    <section
      data-testid={`seat-${id}`}
      data-rotation={rotation}
      data-facing={facingEdge(rotation)}
      data-color={color.id}
      data-out={out !== null}
      data-danger={level}
      data-anim-seat={id}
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
        ref={inner}
        className={`relative isolate h-full w-full overflow-hidden rounded-seat border-2 [container-type:size] ${grey ? 'grayscale' : ''}`}
        style={{
          borderColor: out === null ? colorVar : 'var(--color-line)',
          background:
            out === null
              ? `color-mix(in oklab, ${colorVar} 16%, var(--color-surface))`
              : 'var(--color-canvas)',
        }}
      >
        <SeatFxBack seat={seat} game={game} testId={`seat-${id}`} />
        <button
          type="button"
          data-zone="minus"
          data-testid={`seat-${id}-minus`}
          aria-label={t('board.lose', { name })}
          disabled={!live}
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
          disabled={!live}
          onClick={gestures.onButtonClick('plus')}
          onKeyDown={gestures.onButtonKeyDown}
          className="absolute inset-y-0 right-0 flex w-1/2 items-center justify-end pr-[5cqw] text-ink-muted outline-offset-[-4px] active:bg-white/10 disabled:cursor-default"
        >
          <span aria-hidden="true" className="text-[clamp(1.5rem,min(20cqh,12cqw),4rem)] font-bold">
            +
          </span>
        </button>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-[1.5cqh] px-[16cqw]">
          <p className="flex max-w-full items-center gap-2 text-[clamp(0.95rem,min(9cqh,6cqw),1.75rem)] font-semibold">
            <SeatShapeIcon shape={color.shape} color={colorVar} size={18} />
            <span className="truncate" data-testid={`seat-${id}-name`}>
              {name}
            </span>
          </p>
          {commanders !== '' && (
            <p
              className="max-w-full truncate text-[clamp(0.7rem,min(6cqh,4cqw),1.1rem)] text-ink-muted"
              data-testid={`seat-${id}-commanders`}
            >
              {commanders}
            </p>
          )}
          {out === null ? (
            <div className="relative">
              <p
                data-testid={`seat-${id}-life`}
                className={`text-[clamp(2rem,min(38cqh,28cqw),11rem)] leading-none font-extrabold tabular-nums ${sources.includes('life') ? 'text-danger' : ''}`}
              >
                <LifeValue value={life} />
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
          ) : (
            <div className="flex flex-col items-center gap-[1cqh] text-center">
              <p
                className="text-[clamp(1.25rem,min(18cqh,12cqw),4rem)] leading-none font-extrabold"
                data-testid={`seat-${id}-ko`}
                data-cause={out.cause}
                data-order={koOrder(game, id)}
              >
                {t('board.out', { order: koOrder(game, id) ?? 0 })}
              </p>
              <p
                className="text-[clamp(0.75rem,min(7cqh,4.5cqw),1.2rem)] text-ink-muted"
                data-testid={`seat-${id}-ko-cause`}
              >
                {causeText(out.cause, out.by, game.seats, t)}
              </p>
              <p className="sr-only" data-testid={`seat-${id}-life`}>
                {life}
              </p>
            </div>
          )}
          {out === null && <SeatChips seat={seat} game={game} danger={sources} />}
        </div>
        {out === null && onOpen !== undefined && (
          <button
            type="button"
            className="absolute top-[2cqh] right-[2cqw] z-10 inline-flex size-11 items-center justify-center rounded-full bg-black/30 text-ink hover:bg-black/50"
            aria-label={t('board.open', { name })}
            title={t('board.open', { name })}
            onClick={onOpen}
            onPointerDown={(e) => e.stopPropagation()}
            data-testid={`seat-${id}-open`}
          >
            <Icon name="sliders" />
          </button>
        )}
        {out !== null && onRevive !== undefined && (
          <button
            type="button"
            className="absolute right-[2cqw] bottom-[2cqh] z-10 inline-flex min-h-tap items-center rounded-xl bg-raised px-3 text-sm font-semibold"
            aria-label={t('board.reviveLabel', { name })}
            onClick={onRevive}
            onPointerDown={(e) => e.stopPropagation()}
            data-testid={`seat-${id}-revive`}
          >
            {t('board.revive')}
          </button>
        )}
        <SeatFxFront seat={seat} game={game} testId={`seat-${id}`} />
        {prompt}
        {children}
      </div>
    </section>
  );
}
