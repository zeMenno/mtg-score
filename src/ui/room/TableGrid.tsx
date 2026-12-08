import { commanderCount, koOrder, type GameState } from '../../core/game/state';
import { dangerLevel } from '../../core/rules/danger';
import { useT } from '../../i18n';
import { SeatChips } from '../board/SeatChips';
import { commanderName } from '../board/commanderText';
import { causeText } from '../board/historyText';
import { seatColor, seatName } from '../board/seatText';
import { SeatShapeIcon } from '../components/SeatShapeIcon';
import { seatColorVar } from '../theme/seats';

const DANGER_CLASS = {
  normal: 'border-line',
  warning: 'border-warning',
  critical: 'border-danger bg-danger/10',
} as const;

/**
 * Every seat with its life large (TV display, spectator mode, tablets): read-only. `prefix`
 * keeps test ids apart between views.
 */
export function TableGrid({
  game,
  prefix,
  size = 'large',
  className = '',
}: {
  game: GameState;
  prefix: string;
  size?: 'large' | 'compact';
  className?: string;
}) {
  const t = useT();
  const cols =
    game.seats.length <= 2 ? 'grid-cols-2' : game.seats.length <= 4 ? 'grid-cols-2' : 'grid-cols-3';
  return (
    <ol
      className={`grid ${size === 'large' ? `${cols} auto-rows-fr lg:grid-cols-4` : 'grid-cols-2'} gap-3 ${className}`}
      data-testid={`${prefix}-grid`}
    >
      {game.seats.map((seat) => {
        const n = seat.id;
        const color = seatColor(seat.color, n);
        const danger = dangerLevel(seat, game.startingLife);
        const active = game.activeSeat === n && game.phase === 'playing';
        const out = seat.out;
        const commanders =
          seat.commanders.length === 0
            ? ''
            : Array.from({ length: commanderCount(seat) }, (_, i) =>
                commanderName(seat, i, t),
              ).join(' + ');
        return (
          <li
            key={n}
            className={`@container relative flex min-h-32 flex-col items-center justify-center gap-1 rounded-seat border-4 bg-surface p-3 text-center ${DANGER_CLASS[danger]} ${active ? 'shadow-[0_0_0_4px_var(--color-accent)]' : ''} ${out === null ? '' : 'opacity-60 grayscale'}`}
            style={{ borderTopColor: seatColorVar(color.index) }}
            data-testid={`${prefix}-seat-${n}`}
            data-active={active}
            data-out={out !== null}
            data-danger={danger}
          >
            <span className="flex max-w-full items-center gap-2 font-semibold">
              <SeatShapeIcon shape={color.shape} color={color.hex} />
              <span className="truncate" data-testid={`${prefix}-seat-${n}-name`}>
                {seatName(seat, t)}
              </span>
            </span>
            {commanders !== '' && (
              <span className="max-w-full truncate text-sm text-ink-muted">{commanders}</span>
            )}
            <span
              className={`${size === 'large' ? 'text-[clamp(3rem,min(30cqw,45cqh),14rem)]' : 'text-5xl'} leading-none font-extrabold tabular-nums`}
              data-testid={`${prefix}-seat-${n}-life`}
            >
              {seat.life}
            </span>
            {out !== null && (
              <span className="text-sm font-semibold" data-testid={`${prefix}-seat-${n}-out`}>
                {t('board.out', { order: koOrder(game, n) ?? 0 })} ·{' '}
                {causeText(out.cause, out.by, game.seats, t)}
              </span>
            )}
            <SeatChips seat={seat} game={game} />
          </li>
        );
      })}
    </ol>
  );
}
