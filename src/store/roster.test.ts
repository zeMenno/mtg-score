import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MtgScoreDb } from '../data/db';
import { createRosterStore } from './roster';

let db: MtgScoreDb;
let n = 0;

beforeEach(async () => {
  n++;
  db = new MtgScoreDb(`roster-store-${n}`);
  await db.open();
});

afterEach(async () => {
  db.close();
  await Dexie.delete(db.name);
});

function makeStore(dbFn: () => MtgScoreDb = () => db) {
  let id = 0;
  return createRosterStore({ db: dbFn, now: () => 42, newId: () => `f${++id}` });
}

describe('roster store', () => {
  it('loads, adds, updates and removes, keeping the list in sync', async () => {
    const store = makeStore();
    expect(store.getState().status).toBe('idle');
    await store.getState().load();
    expect(store.getState()).toMatchObject({ status: 'ready', friends: [] });

    const added = await store.getState().add({ name: 'Anna', color: 'sky' });
    expect(added).toMatchObject({ id: 'f1', name: 'Anna', createdAt: 42 });
    expect(store.getState().friends.map((f) => f.name)).toEqual(['Anna']);

    expect(await store.getState().add({ name: 'ANNA', color: null })).toBe('duplicate');
    expect(store.getState().friends).toHaveLength(1);

    expect(await store.getState().update('f1', { name: 'Annie', color: null })).toBeNull();
    expect(store.getState().friends[0]).toMatchObject({ name: 'Annie', color: null });
    expect(await store.getState().update('f1', { name: ' ', color: null })).toBe('empty');

    await store.getState().remove('f1');
    expect(store.getState().friends).toEqual([]);
  });

  it('a second load while loading is ignored', async () => {
    const store = makeStore();
    const first = store.getState().load();
    await store.getState().load();
    await first;
    expect(store.getState().status).toBe('ready');
  });

  it('reports a database error', async () => {
    const store = makeStore(() => {
      throw new Error('no IndexedDB');
    });
    await store.getState().load();
    expect(store.getState().status).toBe('error');
  });
});
