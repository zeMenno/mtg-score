import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SNAPSHOT_INTERVAL, replay, takeSnapshot } from '../core/game/replay';
import { lifeDraft, play, revert, startedGame, type Played } from '../core/game/testkit';
import { presetLayout } from '../core/table/layout';
import type { GameEvent } from '../core/game/types';
import { MtgScoreDb, type EventRow } from './db';
import {
  SNAPSHOTS_KEPT,
  appendEvents,
  createGame,
  getCurrentGameId,
  loadCurrentGame,
  loadGame,
  saveArrangement,
  setCurrentGameId,
} from './games';
import { cleanDismissals, saveDismissals } from './games';

let db: MtgScoreDb;
let n = 0;

beforeEach(async () => {
  n++;
  db = new MtgScoreDb(`games-test-${n}`);
  await db.open();
});

afterEach(async () => {
  db.close();
  await Dexie.delete(db.name);
});

async function stored(game: Played) {
  return createGame(db, game.events, game.state, 500);
}

/** Appends like the store does: one call per event, snapshot when due. */
async function appendOneByOne(base: Played, more: Played) {
  for (const event of more.events.slice(base.events.length)) {
    const state = replay(more.events.slice(0, event.seq));
    const snaps = event.seq % SNAPSHOT_INTERVAL === 0 ? [takeSnapshot(state)] : [];
    await appendEvents(db, base.state.gameId as string, [event], state, snaps, 600 + event.seq);
  }
}

describe('games repository', () => {
  it('creates a game, makes it current and loads it back', async () => {
    const game = startedGame(4);
    const record = await stored(game);
    expect(record).toEqual({
      id: game.state.gameId,
      status: 'active',
      createdAt: 500,
      updatedAt: 500,
      startingLife: 40,
      seatCount: 4,
      lastSeq: game.state.seq,
      arrangement: null,
    });
    expect(await getCurrentGameId(db)).toBe(game.state.gameId);
    const loaded = await loadCurrentGame(db);
    expect(loaded).toEqual({
      record: { ...record, dismissed: {} },
      events: game.events,
      state: game.state,
      recovered: false,
    });
  });

  it('saves and loads "Not yet" dismissals; garbage loads as none', async () => {
    const game = startedGame(2);
    await stored(game);
    const id = game.state.gameId as string;
    await saveDismissals(db, id, { 'ko:1': 'life=0' });
    expect((await loadGame(db, id))?.record.dismissed).toEqual({ 'ko:1': 'life=0' });
    await db.games.update(id, { dismissed: 'nonsense' as never });
    expect((await loadGame(db, id))?.record.dismissed).toEqual({});
  });

  it('appends events in order and survives reopening the database', async () => {
    const base = startedGame(2);
    await stored(base);
    const more = play([lifeDraft(1, -5), lifeDraft(2, 3)], base);
    await appendOneByOne(base, more);
    db.close();
    db = new MtgScoreDb(db.name);
    const loaded = await loadGame(db, base.state.gameId as string);
    expect(loaded?.events).toEqual(more.events);
    expect(loaded?.state).toEqual(more.state);
    expect(loaded?.record).toMatchObject({
      lastSeq: more.state.seq,
      updatedAt: 600 + more.state.seq,
    });
  });

  it('never stores the same seq twice', async () => {
    const base = startedGame(2);
    await stored(base);
    const more = play([lifeDraft(1, -1)], base);
    await appendOneByOne(base, more);
    await expect(
      appendEvents(db, base.state.gameId as string, more.events.slice(-1), more.state),
    ).rejects.toThrow();
    expect(await db.events.count()).toBe(more.events.length);
  });

  it('ignores an empty append', async () => {
    const base = startedGame(2);
    await stored(base);
    await appendEvents(db, base.state.gameId as string, [], base.state);
    expect((await db.games.get(base.state.gameId as string))?.updatedAt).toBe(500);
  });

  it('writes a snapshot every 50 events and keeps only the newest ones', async () => {
    const base = startedGame(4);
    await stored(base);
    const drafts = Array.from({ length: 160 }, (_, i) =>
      lifeDraft((i % 4) + 1, i % 3 === 0 ? 2 : -1),
    );
    const more = play(drafts, base);
    await appendOneByOne(base, more);
    const keys = await db.snapshots.orderBy('[gameId+seq]').primaryKeys();
    expect(keys.map((k) => k[1])).toEqual([100, 150]);
    expect(keys).toHaveLength(SNAPSHOTS_KEPT);
    const loaded = await loadGame(db, base.state.gameId as string);
    expect(loaded?.state).toEqual(more.state);
    expect(loaded?.events).toHaveLength(more.events.length);
  });

  it('loads from the snapshot (a poisoned snapshot shows it is used)', async () => {
    const base = startedGame(2);
    await stored(base);
    const more = play(
      Array.from({ length: 60 }, () => lifeDraft(1, -1)),
      base,
    );
    await appendOneByOne(base, more);
    const [key] = await db.snapshots.toCollection().primaryKeys();
    const snap = await db.snapshots.get(key as [string, number]);
    await db.snapshots.put({
      ...(snap as NonNullable<typeof snap>),
      state: { ...(snap?.state as NonNullable<typeof snap>['state']), startingLife: 7 },
    });
    expect((await loadGame(db, base.state.gameId as string))?.state.startingLife).toBe(7);
  });

  it('marks the game ended and back to active after undo', async () => {
    const base = startedGame(2);
    await stored(base);
    const ended = play(
      [{ type: 'game/ended', actor: 'table', payload: { reason: 'manual', winner: 1 } }],
      base,
    );
    await appendOneByOne(base, ended);
    expect((await db.games.get(base.state.gameId as string))?.status).toBe('ended');
    const reopened = play([revert(ended.events.at(-1)?.id as string)], ended);
    await appendOneByOne(ended, reopened);
    expect((await db.games.get(base.state.gameId as string))?.status).toBe('active');
  });

  it('saves and validates the seat arrangement', async () => {
    const base = startedGame(3);
    await stored(base);
    const id = base.state.gameId as string;
    const arrangement = presetLayout(3, 800, 600).seats.map((s) => ({ ...s, rotation: 12 }));
    await saveArrangement(db, id, arrangement);
    expect((await loadGame(db, id))?.record.arrangement).toEqual(arrangement);
    await saveArrangement(db, id, null);
    expect((await loadGame(db, id))?.record.arrangement).toBeNull();
    await db.games.update(id, { arrangement: [{ seat: 'x' }] as never });
    expect((await loadGame(db, id))?.record.arrangement).toBeNull();
    await db.games.update(id, { arrangement: 'nope' as never });
    expect((await loadGame(db, id))?.record.arrangement).toBeNull();
  });

  it('cuts a damaged log at the last valid event', async () => {
    const base = startedGame(2);
    await stored(base);
    const more = play([lifeDraft(1, -1), lifeDraft(1, -2)], base);
    await appendOneByOne(base, more);
    const id = base.state.gameId as string;
    await db.events.put({
      ...(more.events.at(-1) as GameEvent),
      gameId: id,
      payload: { seat: 99, delta: -2 },
    } as EventRow);
    const loaded = await loadGame(db, id);
    expect(loaded?.recovered).toBe(true);
    expect(loaded?.events).toEqual(more.events.slice(0, -1));
    expect(loaded?.state.seats[0]?.life).toBe(39);
  });

  it('gives up on a log without a single valid event', async () => {
    const base = startedGame(2);
    await stored(base);
    const id = base.state.gameId as string;
    await db.events.put({
      ...(base.events[0] as GameEvent),
      gameId: id,
      payload: { startingLife: 40, seatCount: 0 },
    } as EventRow);
    expect(await loadGame(db, id)).toBeNull();
  });

  it('returns null for unknown or missing games', async () => {
    expect(await loadCurrentGame(db)).toBeNull();
    expect(await loadGame(db, 'nope')).toBeNull();
    await setCurrentGameId(db, 'gone');
    expect(await getCurrentGameId(db)).toBe('gone');
    expect(await loadCurrentGame(db)).toBeNull();
    await setCurrentGameId(db, null);
    expect(await getCurrentGameId(db)).toBeNull();
  });
});

describe('dismissals (P2)', () => {
  it('cleanDismissals keeps only string signatures', () => {
    expect(cleanDismissals({ 'ko:1': 'life=0', bad: 3 })).toEqual({ 'ko:1': 'life=0' });
    expect(cleanDismissals(null)).toEqual({});
    expect(cleanDismissals(['x'])).toEqual({});
    expect(cleanDismissals('x')).toEqual({});
    expect(cleanDismissals(undefined)).toEqual({});
  });
});
