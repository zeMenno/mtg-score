/**
 * Saved friends roster: names (and a favourite colour) to pick from when setting up a game.
 */
import { cleanName } from '../core/game/setup';
import type { SeatColorId } from '../core/game/types';
import { nameKey, type MtgScoreDb, type RosterRow } from './db';

export type FriendInput = { name: string; color: SeatColorId | null };
export type RosterError = 'empty' | 'duplicate';

/** Friends, most recently played first, then by name. */
export async function listFriends(db: MtgScoreDb): Promise<RosterRow[]> {
  const rows = await db.roster.toArray();
  return rows.sort(
    (a, b) => (b.lastPlayedAt ?? -1) - (a.lastPlayedAt ?? -1) || a.nameKey.localeCompare(b.nameKey),
  );
}

async function validate(
  db: MtgScoreDb,
  name: string,
  exceptId: string | null,
): Promise<RosterError | null> {
  const clean = cleanName(name);
  if (clean === '') return 'empty';
  const same = await db.roster.where('nameKey').equals(nameKey(clean)).first();
  return same !== undefined && same.id !== exceptId ? 'duplicate' : null;
}

export async function addFriend(
  db: MtgScoreDb,
  id: string,
  input: FriendInput,
  at: number,
): Promise<RosterError | RosterRow> {
  return db.transaction('rw', db.roster, async () => {
    const error = await validate(db, input.name, null);
    if (error !== null) return error;
    const name = cleanName(input.name);
    const row: RosterRow = {
      id,
      name,
      nameKey: nameKey(name),
      color: input.color,
      createdAt: at,
      updatedAt: at,
      lastPlayedAt: null,
    };
    await db.roster.add(row);
    return row;
  });
}

export async function updateFriend(
  db: MtgScoreDb,
  id: string,
  input: FriendInput,
  at: number,
): Promise<RosterError | null> {
  return db.transaction('rw', db.roster, async () => {
    const error = await validate(db, input.name, id);
    if (error !== null) return error;
    const name = cleanName(input.name);
    await db.roster.update(id, { name, nameKey: nameKey(name), color: input.color, updatedAt: at });
    return null;
  });
}

export async function removeFriend(db: MtgScoreDb, id: string): Promise<void> {
  await db.roster.delete(id);
}

/** Marks friends as just played (sorts them to the top). */
export async function touchFriends(
  db: MtgScoreDb,
  ids: readonly string[],
  at: number,
): Promise<void> {
  if (ids.length === 0) return;
  await db.roster
    .where('id')
    .anyOf([...ids])
    .modify({ lastPlayedAt: at });
}
