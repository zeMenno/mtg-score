/**
 * Room games in IndexedDB, like local games: every event in the `events` table (keyed by game and
 * seq), a `games` record per game marked with its room number, and the room's meta (seats,
 * devices, host, epoch) in the `meta` table under `room:<number>`. Room games never become the
 * device's "current game" (that is the shared-tablet game).
 */
import Dexie from 'dexie';
import { applyEvent, canApply } from '../core/game/reducer';
import { initialState, type GameState } from '../core/game/state';
import type { GameEvent } from '../core/game/types';
import { isRoomMeta } from '../core/room/messages';
import type { RoomMeta } from '../core/room/types';
import type { RoomStorage, StoredRoom } from '../core/room/storage';
import type { EventRow, GameRecord, MtgScoreDb } from './db';

export function roomKey(room: string): string {
  return `room:${room}`;
}

type RoomRow = { meta: RoomMeta; gameId: string | null; savedAt: number };

function parseRoomRow(value: string | null | undefined): RoomRow | null {
  if (typeof value !== 'string') return null;
  let row: unknown;
  try {
    row = JSON.parse(value);
  } catch {
    return null;
  }
  if (typeof row !== 'object' || row === null) return null;
  const { meta, gameId, savedAt } = row as Record<string, unknown>;
  if (!isRoomMeta(meta) || typeof savedAt !== 'number') return null;
  if (gameId !== null && typeof gameId !== 'string') return null;
  return { meta, gameId, savedAt };
}

function record(room: string, gameId: string, state: GameState, at: number): GameRecord {
  return {
    id: gameId,
    status: state.phase === 'ended' ? 'ended' : 'active',
    createdAt: state.createdAt ?? at,
    updatedAt: at,
    startingLife: state.startingLife,
    seatCount: state.seats.length,
    lastSeq: state.seq,
    arrangement: null,
    room,
  };
}

function rows(gameId: string, events: readonly GameEvent[]): EventRow[] {
  return events.map((e) => ({ ...e, gameId }));
}

export async function saveRoomMeta(
  db: MtgScoreDb,
  room: string,
  meta: RoomMeta,
  gameId: string | null,
  savedAt: number,
): Promise<void> {
  const value: RoomRow = { meta, gameId, savedAt };
  await db.meta.put({ key: roomKey(room), value: JSON.stringify(value) });
}

/** Appends events of a room game (creating its record on the first events). */
export async function appendRoomEvents(
  db: MtgScoreDb,
  room: string,
  gameId: string,
  events: readonly GameEvent[],
  state: GameState,
  at: number,
): Promise<void> {
  if (events.length === 0) return;
  await db.transaction('rw', [db.games, db.events], async () => {
    // put, not add: an event the log had before a replace may be written again.
    await db.events.bulkPut(rows(gameId, events));
    await db.games.put(record(room, gameId, state, at));
  });
}

/** Replaces a room game's log (a new game, or the host's log after a handover). */
export async function replaceRoomLog(
  db: MtgScoreDb,
  room: string,
  gameId: string | null,
  events: readonly GameEvent[],
  state: GameState,
  at: number,
): Promise<void> {
  if (gameId === null) return;
  await db.transaction('rw', [db.games, db.events], async () => {
    await db.events
      .where('[gameId+seq]')
      .between([gameId, Dexie.minKey], [gameId, Dexie.maxKey])
      .delete();
    if (events.length === 0) return;
    await db.events.bulkAdd(rows(gameId, events));
    await db.games.put(record(room, gameId, state, at));
  });
}

/** The longest valid prefix of a stored log. */
function validPrefix(events: readonly GameEvent[]): GameEvent[] {
  let state = initialState();
  const good: GameEvent[] = [];
  for (const event of events) {
    if (!canApply(state, event)) break;
    state = applyEvent(state, event);
    good.push(event);
  }
  return good;
}

export async function loadRoom(db: MtgScoreDb, room: string): Promise<StoredRoom | null> {
  return db.transaction('r', [db.meta, db.events], async () => {
    const row = parseRoomRow((await db.meta.get(roomKey(room)))?.value);
    if (row === null) return null;
    const events =
      row.gameId === null
        ? []
        : (
            await db.events
              .where('[gameId+seq]')
              .between([row.gameId, Dexie.minKey], [row.gameId, Dexie.maxKey])
              .toArray()
          ).map(({ gameId: _gameId, ...event }) => event);
    return {
      meta: row.meta,
      gameId: row.gameId,
      events: validPrefix(events),
      savedAt: row.savedAt,
    };
  });
}

/**
 * The session's storage on IndexedDB. Writes run one after another in the order they were made;
 * `idle()` resolves when everything is written.
 */
export function createRoomStorage(db: () => MtgScoreDb, now: () => number) {
  let queue: Promise<void> = Promise.resolve();
  let pending = 0;
  const listeners = new Set<() => void>();
  const run = (write: () => Promise<void>) => {
    pending++;
    queue = queue
      .then(write)
      .catch(() => undefined)
      .finally(() => {
        pending--;
        for (const listener of listeners) listener();
      });
  };
  const storage: RoomStorage & {
    idle: () => Promise<void>;
    writing: () => number;
    onWritten: (listener: () => void) => () => void;
  } = {
    load: (room) => loadRoom(db(), room),
    saveMeta: (room, meta, gameId, at) => run(() => saveRoomMeta(db(), room, meta, gameId, at)),
    append: (room, gameId, events, state) =>
      run(() => appendRoomEvents(db(), room, gameId, [...events], state, now())),
    replace: (room, gameId, events, state) =>
      run(() => replaceRoomLog(db(), room, gameId, [...events], state, now())),
    idle: () => queue,
    writing: () => pending,
    onWritten: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return storage;
}
