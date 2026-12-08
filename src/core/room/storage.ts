/**
 * Where a device keeps its rooms (IndexedDB in the app, memory in tests). Only the contract
 * lives here; src/data/rooms.ts implements it and src/net/session.ts uses it.
 */
import type { GameState } from '../game/state';
import type { GameEvent } from '../game/types';
import type { Stored } from './node';
import type { RoomMeta } from './types';

/** A stored room with the time it was last saved (old rooms are not resumed). */
export type StoredRoom = Stored & { savedAt: number };

export interface RoomStorage {
  load(room: string): Promise<StoredRoom | null>;
  saveMeta(room: string, meta: RoomMeta, gameId: string | null, at: number): void;
  append(room: string, gameId: string, events: readonly GameEvent[], state: GameState): void;
  replace(
    room: string,
    gameId: string | null,
    events: readonly GameEvent[],
    state: GameState,
  ): void;
}
