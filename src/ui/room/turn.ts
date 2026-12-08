import { getSeat, nextAliveSeat, type GameState } from '../../core/game/state';
import type { SeatId } from '../../core/game/types';

/** Whether `seat` may end the current turn: it is theirs, or the active player is out and they are next. */
export function canPassTurn(game: GameState, seat: SeatId | null): boolean {
  if (seat === null || game.phase !== 'playing' || game.activeSeat === null) return false;
  if (game.activeSeat === seat) return getSeat(game, seat)?.out === null;
  const active = getSeat(game, game.activeSeat);
  return active?.out != null && nextAliveSeat(game, game.activeSeat) === seat;
}
