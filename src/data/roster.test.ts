import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MtgScoreDb } from './db';
import { addFriend, listFriends, removeFriend, touchFriends, updateFriend } from './roster';

let db: MtgScoreDb;
let n = 0;

beforeEach(async () => {
  n++;
  db = new MtgScoreDb(`roster-test-${n}`);
  await db.open();
});

afterEach(async () => {
  db.close();
  await Dexie.delete(db.name);
});

describe('roster repository', () => {
  it('adds a friend with a cleaned name', async () => {
    const row = await addFriend(db, 'f1', { name: '  Anna  ', color: 'sky' }, 10);
    expect(row).toEqual({
      id: 'f1',
      name: 'Anna',
      nameKey: 'anna',
      color: 'sky',
      createdAt: 10,
      updatedAt: 10,
      lastPlayedAt: null,
    });
    expect(await listFriends(db)).toEqual([row]);
  });

  it('rejects empty and duplicate names (case-insensitive)', async () => {
    expect(await addFriend(db, 'f0', { name: '   ', color: null }, 1)).toBe('empty');
    await addFriend(db, 'f1', { name: 'Anna', color: null }, 1);
    expect(await addFriend(db, 'f2', { name: ' anna ', color: 'red' }, 2)).toBe('duplicate');
    expect(await db.roster.count()).toBe(1);
  });

  it('edits a friend, allowing the same name and refusing another friend’s', async () => {
    await addFriend(db, 'f1', { name: 'Anna', color: null }, 1);
    await addFriend(db, 'f2', { name: 'Bas', color: null }, 1);
    expect(await updateFriend(db, 'f1', { name: 'ANNA', color: 'green' }, 5)).toBeNull();
    expect(await db.roster.get('f1')).toMatchObject({
      name: 'ANNA',
      nameKey: 'anna',
      color: 'green',
      updatedAt: 5,
    });
    expect(await updateFriend(db, 'f1', { name: 'bas', color: null }, 6)).toBe('duplicate');
    expect(await updateFriend(db, 'f1', { name: '', color: null }, 6)).toBe('empty');
    expect((await db.roster.get('f1'))?.name).toBe('ANNA');
  });

  it('removes a friend', async () => {
    await addFriend(db, 'f1', { name: 'Anna', color: null }, 1);
    await removeFriend(db, 'f1');
    expect(await listFriends(db)).toEqual([]);
  });

  it('lists recently played friends first, then by name', async () => {
    await addFriend(db, 'a', { name: 'Zoë', color: null }, 1);
    await addFriend(db, 'b', { name: 'anna', color: null }, 1);
    await addFriend(db, 'c', { name: 'Bas', color: null }, 1);
    await addFriend(db, 'd', { name: 'Kim', color: null }, 1);
    await touchFriends(db, ['a'], 100);
    await touchFriends(db, ['d'], 200);
    await touchFriends(db, [], 300);
    expect((await listFriends(db)).map((f) => f.name)).toEqual(['Kim', 'Zoë', 'anna', 'Bas']);
  });
});
