import type { GameState } from '../../core/game/state';
import type { SeatId } from '../../core/game/types';
import { useT } from '../../i18n';
import { useRoom } from '../../store/rooms';
import { nameOf } from '../board/seatText';
import { formatDuration, useNow } from './useNow';

/** "Your turn · 1:42" / "Anna's turn · 0:42", with the turn number and a running timer. */
export function TurnStatus({
  game,
  seat,
  className = '',
}: {
  game: GameState;
  seat: SeatId | null;
  className?: string;
}) {
  const t = useT();
  const offset = useRoom((s) => s.clockOffset);
  const now = useNow(1000);
  const active = game.activeSeat;
  if (active === null || game.phase === 'empty' || game.phase === 'setup') return null;
  const mine = active === seat;
  const elapsed = now + offset - (game.turnStartedAt ?? now + offset);
  const who = mine ? t('turn.yours') : t('turn.theirs', { name: nameOf(game.seats, active, t) });
  return (
    <p
      className={`flex flex-wrap items-baseline gap-x-2 tabular-nums ${className}`}
      data-testid="turn-status"
      data-mine={mine}
      data-active={active}
      data-turn={game.turn}
    >
      <span className="font-bold" data-testid="turn-who">
        {who}
      </span>
      <span aria-hidden="true">·</span>
      <span data-testid="turn-timer" aria-label={t('turn.timerLabel')}>
        {formatDuration(elapsed)}
      </span>
      <span className="text-ink-muted" data-testid="turn-number">
        {t('turn.number', { turn: game.turn })}
      </span>
    </p>
  );
}
