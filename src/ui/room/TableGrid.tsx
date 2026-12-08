import { LayoutGroup, motion } from 'motion/react';
import { useMemo, useRef } from 'react';
import { commanderCount, koOrder, type GameState, type SeatState } from '../../core/game/state';
import type { SeatId } from '../../core/game/types';
import { useT } from '../../i18n';
import { LifeValue, SeatFxBack, SeatFxFront } from '../anim/SeatFx';
import { useShake } from '../anim/hooks';
import { useRunning } from '../anim/context';
import { useSeatDanger } from '../anim/useSeatDanger';
import { SeatChips } from '../board/SeatChips';
import { commanderName } from '../board/commanderText';
import { causeText } from '../board/historyText';
import { seatColor, seatName } from '../board/seatText';
import { SeatShapeIcon } from '../components/SeatShapeIcon';
import { seatColorVar } from '../theme/seats';

const DANGER_CLASS = {
  normal: 'border-line',
  warning: 'border-warning',
  critical: 'border-danger',
  lethal: 'border-danger',
} as const;

type Size = 'large' | 'compact';

/** One seat: life large, danger, hits; out seats are small grey tiles. */
function GridTile({
  game,
  seat,
  prefix,
  size,
  small,
}: {
  game: GameState;
  seat: SeatState;
  prefix: string;
  size: Size;
  small: boolean;
}) {
  const t = useT();
  const ref = useRef<HTMLLIElement>(null);
  const n = seat.id;
  useShake(ref, n);
  const { level, sources } = useSeatDanger(seat, game);
  const color = seatColor(seat.color, n);
  const active = game.activeSeat === n && game.phase === 'playing';
  const out = seat.out;
  const commanders =
    seat.commanders.length === 0
      ? ''
      : Array.from({ length: commanderCount(seat) }, (_, i) => commanderName(seat, i, t)).join(
          ' + ',
        );
  const lifeSize = small
    ? 'text-3xl'
    : size === 'large'
      ? 'text-[clamp(3rem,min(30cqw,45cqh),14rem)]'
      : 'text-5xl';
  return (
    <motion.li
      ref={ref}
      layout
      layoutId={`${prefix}-${String(n)}`}
      transition={{ duration: 0.45 }}
      className={`@container relative isolate flex flex-col items-center justify-center gap-1 overflow-hidden rounded-seat border-4 bg-surface p-3 text-center ${small ? 'min-h-20 w-40 opacity-60 grayscale' : 'min-h-32'} ${DANGER_CLASS[level]} ${active ? 'shadow-[0_0_0_4px_var(--color-accent)]' : ''}`}
      style={{ borderTopColor: seatColorVar(color.index) }}
      data-testid={`${prefix}-seat-${n}`}
      data-anim-seat={n}
      data-active={active}
      data-out={out !== null}
      data-danger={level}
    >
      <SeatFxBack seat={seat} game={game} testId={`${prefix}-seat-${n}`} />
      <span className="flex max-w-full items-center gap-2 font-semibold">
        <SeatShapeIcon shape={color.shape} color={color.hex} />
        <span className="truncate" data-testid={`${prefix}-seat-${n}-name`}>
          {seatName(seat, t)}
        </span>
      </span>
      {commanders !== '' && !small && (
        <span className="max-w-full truncate text-sm text-ink-muted">{commanders}</span>
      )}
      <span
        className={`${lifeSize} leading-none font-extrabold tabular-nums ${sources.includes('life') ? 'text-danger' : ''}`}
        data-testid={`${prefix}-seat-${n}-life`}
      >
        <LifeValue value={seat.life} />
      </span>
      {out !== null && (
        <span className="text-sm font-semibold" data-testid={`${prefix}-seat-${n}-out`}>
          {t('board.out', { order: koOrder(game, n) ?? 0 })} ·{' '}
          {causeText(out.cause, out.by, game.seats, t)}
        </span>
      )}
      {!small && <SeatChips seat={seat} game={game} danger={sources} />}
      <SeatFxFront seat={seat} game={game} testId={`${prefix}-seat-${n}`} />
    </motion.li>
  );
}

/** Out seats whose defeat has finished playing (they move to the small row). */
function useCollapsed(game: GameState): Set<SeatId> {
  const defeating = useRunning((a) => a.kind === 'defeat');
  return useMemo(() => {
    const busy = new Set(defeating.map((a) => ('seat' in a ? a.seat : 0)));
    return new Set(game.seats.filter((s) => s.out !== null && !busy.has(s.id)).map((s) => s.id));
  }, [game.seats, defeating]);
}

/**
 * Every seat with its life large (TV display, spectator mode, tablets): read-only. `prefix`
 * keeps test ids apart between views. Seats that are out collapse into a row of small grey
 * tiles once their defeat has played, and the others grow to fill the space.
 */
export function TableGrid({
  game,
  prefix,
  size = 'large',
  className = '',
}: {
  game: GameState;
  prefix: string;
  size?: Size;
  className?: string;
}) {
  const collapsed = useCollapsed(game);
  const main = game.seats.filter((s) => !collapsed.has(s.id));
  const out = game.seats.filter((s) => collapsed.has(s.id));
  const cols = main.length <= 4 ? 'grid-cols-2' : 'grid-cols-3';
  return (
    <LayoutGroup id={prefix}>
      <div className={`flex flex-col gap-3 ${className}`} data-testid={`${prefix}-grid`}>
        <ol
          className={`grid flex-1 ${size === 'large' ? `${cols} auto-rows-fr lg:grid-cols-4` : 'grid-cols-2'} gap-3`}
        >
          {main.map((seat) => (
            <GridTile
              key={seat.id}
              game={game}
              seat={seat}
              prefix={prefix}
              size={size}
              small={false}
            />
          ))}
        </ol>
        {out.length > 0 && (
          <ol className="flex flex-wrap justify-center gap-3" data-testid={`${prefix}-out`}>
            {out.map((seat) => (
              <GridTile key={seat.id} game={game} seat={seat} prefix={prefix} size={size} small />
            ))}
          </ol>
        )}
      </div>
    </LayoutGroup>
  );
}
