import { useMemo } from 'react';
import { dangerLevel, dangerSources, heartbeatMs, type DangerLevel } from '../../core/rules/danger';
import { pendingSuggestions } from '../../core/rules/knockout';
import type { GameState, SeatState } from '../../core/game/state';
import { useSettings } from '../../store/settings';
import { useBoard } from '../board/gameStore';

export type SeatDanger = {
  level: DangerLevel;
  /** Heartbeat period in ms, or null. */
  heartbeat: number | null;
  /** What causes it ('life', 'poison', commander keys): those chips glow. */
  sources: string[];
};

/** A seat's danger level with the device's thresholds; 'lethal' while a knockout is asked. */
export function useSeatDanger(seat: SeatState, game: GameState): SeatDanger {
  const thresholds = useSettings((s) => s.danger);
  const dismissed = useBoard((s) => s.dismissed);
  return useMemo(() => {
    const lethal = pendingSuggestions(game, dismissed).some(
      (s) => s.kind === 'eliminate' && s.seat === seat.id,
    );
    const options = { thresholds, lethal };
    return {
      level: dangerLevel(seat, game.startingLife, options),
      heartbeat: heartbeatMs(seat, game.startingLife, options),
      sources: dangerSources(seat, game.startingLife, thresholds),
    };
  }, [seat, game, dismissed, thresholds]);
}
