/**
 * IndexedDB (Dexie): games with their full event logs and snapshots, the friends roster and a few
 * device-level values (the current game). Later phases add decks, stats and the Scryfall cache.
 *
 * Schema versions are append-only: never edit a released version, add a new one with an upgrade
 * function and a migration test (src/data/db.test.ts).
 */
import Dexie, { type Table, type Transaction } from 'dexie';
import type { GameEvent, SeatColorId } from '../core/game/types';
import type { SeatPlacement } from '../core/table/layout';
import type { Snapshot } from '../core/game/replay';

export const DB_NAME = 'mtg-score';

export type GameStatus = 'active' | 'ended';

export type GameRecord = {
  /** = id of the game's `game/created` event. */
  id: string;
  status: GameStatus;
  createdAt: number;
  updatedAt: number;
  startingLife: number;
  seatCount: number;
  /** Seq of the newest stored event. */
  lastSeq: number;
  /** Seat arrangement from the table editor; null = preset layout. Device-local, not an event. */
  arrangement: SeatPlacement[] | null;
  /**
   * Knockout suggestions answered with "Not yet" (rules engine dismissals: key → signature).
   * Device-local and not indexed, so adding it (P2) needed no schema version.
   */
  dismissed?: Record<string, string>;
  /** Room number for a game played in a room (P3); absent for shared-tablet games. Not indexed. */
  room?: string;
};

export type EventRow = GameEvent & { gameId: string };
export type SnapshotRow = Snapshot & { gameId: string };

export type RosterRow = {
  id: string;
  name: string;
  /** Lower-cased trimmed name: case-insensitive sorting and duplicate checks (schema v2). */
  nameKey: string;
  /** Favourite seat colour; null = none. */
  color: SeatColorId | null;
  createdAt: number;
  updatedAt: number;
  /** Last time this friend was seated in a started game (schema v2). */
  lastPlayedAt: number | null;
};

export type MetaRow = { key: string; value: string | null };

/** Index definitions per schema version (Dexie `stores()` syntax; only changed tables listed). */
export const SCHEMA: Readonly<Record<number, Readonly<Record<string, string>>>> = {
  1: {
    games: 'id, status, createdAt',
    events: '[gameId+seq], gameId',
    snapshots: '[gameId+seq], gameId',
    roster: 'id, name',
    meta: 'key',
  },
  2: {
    games: 'id, status, createdAt, updatedAt',
    roster: 'id, nameKey, lastPlayedAt',
  },
};

export const DB_VERSION = 2;

export function nameKey(name: string): string {
  return name.trim().toLocaleLowerCase();
}

/**
 * v1 → v2: roster rows get `nameKey`, `updatedAt` and `lastPlayedAt`; games get `updatedAt`.
 */
export async function migrateToV2(tx: Transaction): Promise<void> {
  await tx
    .table('roster')
    .toCollection()
    .modify((row: Partial<RosterRow> & { name: string; createdAt: number }) => {
      row.nameKey = nameKey(row.name);
      row.updatedAt ??= row.createdAt;
      row.lastPlayedAt ??= null;
      row.color ??= null;
    });
  await tx
    .table('games')
    .toCollection()
    .modify((row: Partial<GameRecord> & { createdAt: number }) => {
      row.updatedAt ??= row.createdAt;
      row.arrangement ??= null;
    });
}

const UPGRADES: Readonly<Record<number, (tx: Transaction) => Promise<void>>> = { 2: migrateToV2 };

/** Declares schema versions 1 … `upTo` on a Dexie instance (tests open older versions). */
export function defineSchema(db: Dexie, upTo = DB_VERSION): void {
  for (let version = 1; version <= upTo; version++) {
    const stores = db.version(version).stores(SCHEMA[version] as Record<string, string>);
    const upgrade = UPGRADES[version];
    if (upgrade) stores.upgrade(upgrade);
  }
}

export class MtgScoreDb extends Dexie {
  declare games: Table<GameRecord, string>;
  declare events: Table<EventRow, [string, number]>;
  declare snapshots: Table<SnapshotRow, [string, number]>;
  declare roster: Table<RosterRow, string>;
  declare meta: Table<MetaRow, string>;

  constructor(name = DB_NAME) {
    super(name);
    defineSchema(this);
  }
}

let shared: MtgScoreDb | null = null;

/** The app's database (opened lazily on first use). */
export function getDb(): MtgScoreDb {
  shared ??= new MtgScoreDb();
  return shared;
}
