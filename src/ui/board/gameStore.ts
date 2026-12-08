import { createContext, useContext } from 'react';
import type { StoreApi, UseBoundStore } from 'zustand';
import { useGame, type GameStore } from '../../store/game';

export type BoardStore = UseBoundStore<StoreApi<GameStore>>;

/**
 * The game store the board components read and change: the device's own game (default) or a
 * room's game, where changes travel to the host as intents (src/store/roomGame.ts). Provided by
 * `GameStoreProvider`.
 */
export const GameStoreContext = createContext<BoardStore>(useGame);

/** Selects from the game store of the nearest provider (the device's own game by default). */
export function useBoard<T>(selector: (store: GameStore) => T): T {
  const store = useContext(GameStoreContext);
  return store(selector);
}
