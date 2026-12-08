import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { lifeDraft, play, startedGame } from '../core/game/testkit';
import { createMeta, setGame } from '../core/room/lobby';
import { MtgScoreDb } from './db';
import { getCurrentGameId } from './games';
import {
  appendRoomEvents,
  createRoomStorage,
  loadRoom,
  replaceRoomLog,
  roomKey,
  saveRoomMeta,
} from './rooms';

let db: MtgScoreDb;
let n = 0;

beforeEach(async () => {
  n++;
  db = new MtgScoreDb(`rooms-test-${n}`);
  await db.open();
});

afterEach(async () => {
  db.close();
  await db.delete();
});

const meta = createMeta({ id: 'h', name: 'Host', role: 'player' });

describe('room storage', () => {
  it('stores a room game and loads it back, without making it the current game', async () => {
    const game = play([lifeDraft(1, -3)], startedGame(2));
    const gameId = game.state.gameId as string;
    await replaceRoomLog(db, '123456', gameId, game.events.slice(0, 4), game.state, 5);
    await appendRoomEvents(db, '123456', gameId, game.events.slice(4), game.state, 6);
    await saveRoomMeta(db, '123456', setGame(meta, gameId), gameId, 7);
    const loaded = await loadRoom(db, '123456');
    expect(loaded).toEqual({
      meta: setGame(meta, gameId),
      gameId,
      events: game.events,
      savedAt: 7,
    });
    expect(await db.games.get(gameId)).toMatchObject({
      room: '123456',
      lastSeq: game.state.seq,
      status: 'active',
    });
    expect(await getCurrentGameId(db)).toBeNull();
  });

  it('replacing a log removes the old events; an empty log leaves no record', async () => {
    const game = startedGame(3);
    const gameId = game.state.gameId as string;
    await replaceRoomLog(db, '1', gameId, game.events, game.state, 1);
    await replaceRoomLog(db, '1', gameId, game.events.slice(0, 2), game.state, 2);
    expect(await db.events.where('gameId').equals(gameId).count()).toBe(2);
    await replaceRoomLog(db, '1', gameId, [], game.state, 3);
    expect(await db.events.where('gameId').equals(gameId).count()).toBe(0);
    await replaceRoomLog(db, '1', null, [], game.state, 3);
    await appendRoomEvents(db, '1', gameId, [], game.state, 4);
    expect(await db.events.count()).toBe(0);
  });

  it('a lobby room loads without a log; damaged rows load as nothing; a damaged log is cut', async () => {
    await saveRoomMeta(db, '2', meta, null, 9);
    expect(await loadRoom(db, '2')).toEqual({ meta, gameId: null, events: [], savedAt: 9 });
    expect(await loadRoom(db, '3')).toBeNull();
    for (const value of [
      '{',
      'null',
      '{"meta":{},"gameId":null,"savedAt":1}',
      JSON.stringify({ meta, gameId: 4, savedAt: 1 }),
      JSON.stringify({ meta, gameId: null }),
      null,
    ]) {
      await db.meta.put({ key: roomKey('4'), value });
      expect(await loadRoom(db, '4')).toBeNull();
    }
    const game = startedGame(2);
    const gameId = game.state.gameId as string;
    const broken = [...game.events, { ...game.events[0]!, seq: game.events.length + 1, id: 'x' }];
    await appendRoomEvents(db, '5', gameId, broken, game.state, 1);
    await saveRoomMeta(db, '5', setGame(meta, gameId), gameId, 1);
    expect((await loadRoom(db, '5'))?.events).toEqual(game.events);
  });

  it('the session storage writes in order and reports when it is idle', async () => {
    let now = 100;
    const storage = createRoomStorage(
      () => db,
      () => now,
    );
    let written = 0;
    const stop = storage.onWritten(() => written++);
    const game = startedGame(2);
    const gameId = game.state.gameId as string;
    storage.replace('9', gameId, game.events.slice(0, 2), game.state);
    storage.append('9', gameId, game.events.slice(2), game.state);
    storage.saveMeta('9', setGame(meta, gameId), gameId, 50);
    expect(storage.writing()).toBe(3);
    await storage.idle();
    expect(storage.writing()).toBe(0);
    expect(written).toBe(3);
    stop();
    now = 200;
    expect((await storage.load('9'))?.events).toEqual(game.events);
    // A failing write does not block the ones after it.
    db.close();
    storage.saveMeta('9', meta, null, 1);
    await storage.idle();
    expect(storage.writing()).toBe(0);
  });
});
