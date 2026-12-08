import type { ReactNode } from 'react';
import { GameStoreContext, type BoardStore } from './gameStore';

/** Makes the board components below use `store` (a room's game) instead of the device's game. */
export function GameStoreProvider({ store, children }: { store: BoardStore; children: ReactNode }) {
  return <GameStoreContext.Provider value={store}>{children}</GameStoreContext.Provider>;
}
