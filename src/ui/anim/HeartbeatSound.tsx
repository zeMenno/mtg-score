import { useEffect } from 'react';
import { getSeat, initialState, newSeat } from '../../core/game/state';
import type { SeatId } from '../../core/game/types';
import { useSettings } from '../../store/settings';
import { useBoard } from '../board/gameStore';
import { playSound } from './feedback';
import { useSeatDanger } from './useSeatDanger';

const NO_GAME = initialState();

/** The optional quiet heartbeat for a phone's own seat in critical danger (sound on only). */
export function HeartbeatSound({ seat }: { seat: SeatId }) {
  const game = useBoard((s) => s.game);
  const sound = useSettings((s) => s.sound);
  const state = getSeat(game, seat) ?? newSeat(seat, game.startingLife);
  const { level, heartbeat } = useSeatDanger(state, game.phase === 'playing' ? game : NO_GAME);
  const beating = sound && game.phase === 'playing' && (level === 'critical' || level === 'lethal');
  useEffect(() => {
    if (!beating || heartbeat === null) return;
    const timer = setInterval(() => playSound('heartbeat'), heartbeat);
    return () => clearInterval(timer);
  }, [beating, heartbeat]);
  return null;
}
