/**
 * Game repository: every event is written as soon as it happens (crash-safe), with a snapshot
 * every SNAPSHOT_INTERVAL events so reloading a long game stays instant.
 */
import Dexie from 'dexie';
import { applyEvent, canApply } from '../core/game/reducer';
import { restore, type Snapshot } from '../core/game/replay';
import { initialState, type GameState } from '../core/game/state';
import type { GameEvent } from '../core/game/types';
import { isSeatPlacement, type SeatPlacement } from '../core/table/layout';
import type { EventRow, GameRecord, GameStatus, MtgScoreDb, SnapshotRow } from './db';

const CURRENT_GAME = 'currentGameId';
/** Snapshots kept per game (older ones are pruned). */
export const SNAPSHOTS_KEPT = 2;

export type LoadedGame = {
  record: GameRecord;
  events: GameEvent[];
  state: GameState;
  /** True when the stored log had a bad event and was cut at the last good one. */
  recovered: boolean;
};

function toRow(gameId: string, event: GameEvent): EventRow {
  return { ...event, gameId };
}

function fromRow(row: EventRow): GameEvent {
  const { gameId: _gameId, ...event } = row;
  return event;
}

function statusOf(state: GameState): GameStatus {
  return state.phase === 'ended' ? 'ended' : 'active';
}

export async function getCurrentGameId(db: MtgScoreDb): Promise<string | null> {
  return (await db.meta.get(CURRENT_GAME))?.value ?? null;
}

export async function setCurrentGameId(db: MtgScoreDb, id: string | null): Promise<void> {
  await db.meta.put({ key: CURRENT_GAME, value: id });
}

/** Stores a new game with its opening events and makes it the current game. */
export async function createGame(
  db: MtgScoreDb,
  events: readonly GameEvent[],
  state: GameState,
  at: number,
): Promise<GameRecord> {
  const record: GameRecord = {
    id: state.gameId as string,
    status: statusOf(state),
    createdAt: at,
    updatedAt: at,
    startingLife: state.startingLife,
    seatCount: state.seats.length,
    lastSeq: state.seq,
    arrangement: null,
  };
  await db.transaction('rw', [db.games, db.events, db.meta], async () => {
    await db.games.add(record);
    await db.events.bulkAdd(events.map((e) => toRow(record.id, e)));
    await setCurrentGameId(db, record.id);
  });
  return record;
}

/**
 * Appends events in one transaction, optionally with a snapshot. `bulkAdd` refuses an existing
 * [gameId+seq], so an event can never be stored twice.
 */
export async function appendEvents(
  db: MtgScoreDb,
  gameId: string,
  events: readonly GameEvent[],
  state: GameState,
  snapshots: readonly Snapshot[] = [],
  at = Date.now(),
): Promise<void> {
  if (events.length === 0) return;
  await db.transaction('rw', [db.games, db.events, db.snapshots], async () => {
    await db.events.bulkAdd(events.map((e) => toRow(gameId, e)));
    await db.games.update(gameId, {
      lastSeq: state.seq,
      status: statusOf(state),
      updatedAt: at,
    });
    if (snapshots.length > 0) {
      await db.snapshots.bulkPut(snapshots.map((s): SnapshotRow => ({ ...s, gameId })));
      const stored = await db.snapshots.where('gameId').equals(gameId).primaryKeys();
      const old = stored.sort((a, b) => b[1] - a[1]).slice(SNAPSHOTS_KEPT);
      await db.snapshots.bulkDelete(old);
    }
  });
}

/** Keeps only a plain `{ key: signature }` record of strings. */
export function cleanDismissals(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
}

export async function saveDismissals(
  db: MtgScoreDb,
  gameId: string,
  dismissed: Readonly<Record<string, string>>,
): Promise<void> {
  await db.games.update(gameId, { dismissed: { ...dismissed } });
}

export async function saveArrangement(
  db: MtgScoreDb,
  gameId: string,
  arrangement: readonly SeatPlacement[] | null,
): Promise<void> {
  await db.games.update(gameId, { arrangement: arrangement === null ? null : [...arrangement] });
}

/** Replays as much of a damaged log as is valid. */
function salvage(events: readonly GameEvent[]): { events: GameEvent[]; state: GameState } {
  let state = initialState();
  const good: GameEvent[] = [];
  for (const event of events) {
    if (!canApply(state, event)) break;
    state = applyEvent(state, event);
    good.push(event);
  }
  return { events: good, state };
}

/** Loads a game: full log for the history, state from the newest snapshot plus the tail. */
export async function loadGame(db: MtgScoreDb, gameId: string): Promise<LoadedGame | null> {
  return db.transaction('r', [db.games, db.events, db.snapshots], async () => {
    const record = await db.games.get(gameId);
    if (record === undefined) return null;
    const rows = await db.events
      .where('[gameId+seq]')
      .between([gameId, Dexie.minKey], [gameId, Dexie.maxKey])
      .toArray();
    const snapshots = await db.snapshots.where('gameId').equals(gameId).toArray();
    const events = rows.map(fromRow);
    const arrangement =
      Array.isArray(record.arrangement) && record.arrangement.every(isSeatPlacement)
        ? record.arrangement
        : null;
    const clean = { ...record, arrangement, dismissed: cleanDismissals(record.dismissed) };
    try {
      const state = restore(events, snapshots);
      return { record: clean, events, state, recovered: false };
    } catch {
      const salvaged = salvage(events);
      if (salvaged.events.length === 0) return null;
      return { record: clean, ...salvaged, recovered: true };
    }
  });
}

/** Loads the current game, if there is one. */
export async function loadCurrentGame(db: MtgScoreDb): Promise<LoadedGame | null> {
  const id = await getCurrentGameId(db);
  return id === null ? null : loadGame(db, id);
}
