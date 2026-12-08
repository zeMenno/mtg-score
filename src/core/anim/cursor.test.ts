import { describe, expect, it } from 'vitest';
import { eliminateDraft } from '../game/drafts';
import { lifeDraft, play, startedGame } from '../game/testkit';
import { TABLE_ACTOR, type GameEvent } from '../game/types';
import { MAX_LIVE_BATCH, advance, cursorAt } from './cursor';

const GAME = 'g1';
const T = TABLE_ACTOR;

describe('animation cursor', () => {
  const base = startedGame(4);
  const grow = (n: number): GameEvent[] =>
    play(
      Array.from({ length: n }, () => lifeDraft(2, -1)),
      base,
    ).events;

  it('a game seen for the first time does not animate (reload)', () => {
    const r = advance(cursorAt(null, []), GAME, base.events);
    expect(r.moments).toEqual([]);
    expect(r.cursor.seq).toBe(base.events.length);
    expect(r.cursor.state).toEqual(base.state);
  });

  it('live events after the cursor animate once', () => {
    const cursor = cursorAt(GAME, base.events);
    const next = play([lifeDraft(2, -5)], base);
    const r = advance(cursor, GAME, next.events);
    expect(r.moments.map((m) => m.kind)).toEqual(['life']);
    expect(r.cursor.state).toEqual(next.state);
    // The same log again: nothing new.
    expect(advance(r.cursor, GAME, next.events).moments).toEqual([]);
  });

  it('events up to quietSeq (a catch-up) jump to their state silently', () => {
    const cursor = cursorAt(GAME, base.events);
    const next = play(
      [lifeDraft(2, -5), eliminateDraft(3, 'concede', null, T), lifeDraft(1, 2)],
      base,
    );
    const quiet = next.events.length - 1;
    const r = advance(cursor, GAME, next.events, quiet);
    expect(r.moments).toEqual([expect.objectContaining({ kind: 'life', seat: 1, delta: 2 })]);
    expect(r.cursor.state).toEqual(next.state);
  });

  it('another game resets without animating', () => {
    const cursor = cursorAt(GAME, base.events);
    const other = play([lifeDraft(2, -5)], startedGame(2));
    const r = advance(cursor, 'g2', other.events);
    expect(r.moments).toEqual([]);
    expect(r.cursor.gameId).toBe('g2');
    expect(r.cursor.state).toEqual(other.state);
  });

  it('a swapped log (handover) or a shorter log resets without animating', () => {
    const a = play([lifeDraft(2, -5)], base);
    const cursor = cursorAt(GAME, a.events);
    const b = play([lifeDraft(3, -5), lifeDraft(3, -1)], base);
    const swapped = b.events.map((e, i) => (i === b.events.length - 2 ? { ...e, id: 'x' } : e));
    expect(advance(cursor, GAME, swapped).moments).toEqual([]);
    const shorter = advance(cursor, GAME, base.events);
    expect(shorter.moments).toEqual([]);
    expect(shorter.cursor.seq).toBe(base.events.length);
  });

  it('a batch larger than MAX_LIVE_BATCH is a catch-up', () => {
    const cursor = cursorAt(GAME, base.events);
    const many = grow(MAX_LIVE_BATCH + 1);
    const r = advance(cursor, GAME, many);
    expect(r.moments).toEqual([]);
    expect(r.cursor.seq).toBe(many.length);
    const exactly = grow(MAX_LIVE_BATCH);
    expect(advance(cursor, GAME, exactly).moments).toHaveLength(MAX_LIVE_BATCH);
  });

  it('works from an empty log', () => {
    const cursor = cursorAt(GAME, []);
    expect(cursor.lastId).toBeNull();
    const r = advance(cursor, GAME, play([lifeDraft(1, -1)], base).events);
    // The whole game arrives live (a guest at the start): only real moments play.
    expect(r.moments.map((m) => m.kind)).toEqual(['life']);
  });
});
