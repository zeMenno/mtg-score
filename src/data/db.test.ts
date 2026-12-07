import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { DB_NAME, DB_VERSION, MtgScoreDb, SCHEMA, defineSchema, getDb, nameKey } from './db';

let counter = 0;
const open: Dexie[] = [];
function uniqueName() {
  counter++;
  return `migration-test-${counter}`;
}

afterEach(async () => {
  for (const db of open.splice(0)) {
    db.close();
    await Dexie.delete(db.name);
  }
});

describe('database schema', () => {
  it('is at the current version with every table', async () => {
    const db = new MtgScoreDb(uniqueName());
    open.push(db);
    await db.open();
    expect(db.verno).toBe(DB_VERSION);
    expect(db.tables.map((t) => t.name).sort()).toEqual([
      'events',
      'games',
      'meta',
      'roster',
      'snapshots',
    ]);
    expect(db.roster.schema.indexes.map((i) => i.name).sort()).toEqual(['lastPlayedAt', 'nameKey']);
  });

  it('declares every version up to the current one', () => {
    expect(Object.keys(SCHEMA).map(Number)).toEqual([1, 2]);
    expect(DB_VERSION).toBe(2);
  });

  it('the shared database uses the app name', () => {
    expect(getDb().name).toBe(DB_NAME);
    expect(getDb()).toBe(getDb());
  });

  it('nameKey lower-cases and trims', () => {
    expect(nameKey('  Anna Bé ')).toBe('anna bé');
  });
});

describe('migration v1 → v2', () => {
  it('upgrades roster and game rows and keeps the event log', async () => {
    const name = uniqueName();
    const v1 = new Dexie(name);
    defineSchema(v1, 1);
    await v1.open();
    expect(v1.verno).toBe(1);
    await v1.table('roster').bulkAdd([
      { id: 'f1', name: '  Anna ', color: 'red', createdAt: 5 },
      { id: 'f2', name: 'BAS', createdAt: 6 },
    ]);
    await v1.table('games').add({
      id: 'g1',
      status: 'active',
      createdAt: 100,
      startingLife: 40,
      seatCount: 2,
      lastSeq: 1,
    });
    await v1.table('events').add({
      gameId: 'g1',
      id: 'g1',
      seq: 1,
      turn: 0,
      actor: 'table',
      at: 100,
      type: 'game/created',
      payload: { startingLife: 40, seatCount: 2 },
    });
    v1.close();

    const db = new MtgScoreDb(name);
    open.push(db);
    await db.open();
    expect(db.verno).toBe(2);
    expect(await db.roster.orderBy('nameKey').toArray()).toEqual([
      {
        id: 'f1',
        name: '  Anna ',
        nameKey: 'anna',
        color: 'red',
        createdAt: 5,
        updatedAt: 5,
        lastPlayedAt: null,
      },
      {
        id: 'f2',
        name: 'BAS',
        nameKey: 'bas',
        color: null,
        createdAt: 6,
        updatedAt: 6,
        lastPlayedAt: null,
      },
    ]);
    expect(await db.games.get('g1')).toMatchObject({ updatedAt: 100, arrangement: null });
    expect(await db.events.count()).toBe(1);
    // The new indexes work on migrated rows.
    expect(await db.roster.where('nameKey').equals('bas').count()).toBe(1);
    expect(await db.games.orderBy('updatedAt').keys()).toEqual([100]);
  });

  it('keeps values that are already there', async () => {
    const name = uniqueName();
    const v1 = new Dexie(name);
    defineSchema(v1, 1);
    await v1.open();
    await v1.table('roster').add({
      id: 'f1',
      name: 'Kim',
      color: 'sky',
      createdAt: 1,
      updatedAt: 9,
      lastPlayedAt: 7,
    });
    await v1.table('games').add({
      id: 'g1',
      status: 'ended',
      createdAt: 1,
      updatedAt: 3,
      arrangement: [],
    });
    v1.close();
    const db = new MtgScoreDb(name);
    open.push(db);
    await db.open();
    expect(await db.roster.get('f1')).toMatchObject({
      updatedAt: 9,
      lastPlayedAt: 7,
      color: 'sky',
    });
    expect(await db.games.get('g1')).toMatchObject({ updatedAt: 3, arrangement: [] });
  });

  it('an empty v1 database upgrades cleanly', async () => {
    const name = uniqueName();
    const v1 = new Dexie(name);
    defineSchema(v1, 1);
    await v1.open();
    v1.close();
    const db = new MtgScoreDb(name);
    open.push(db);
    await db.open();
    expect(db.verno).toBe(2);
    expect(await db.roster.count()).toBe(0);
  });
});
