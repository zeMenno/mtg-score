import { describe, expect, it } from 'vitest';
import { DURATION_MS } from '../../core/anim/schedule';
import { eliminateDraft } from '../../core/game/drafts';
import { lifeDraft, play, startedGame } from '../../core/game/testkit';
import { TABLE_ACTOR } from '../../core/game/types';
import { createAnimEngine } from './animStore';

function fakeClock() {
  let now = 1000;
  let timers: { at: number; fn: () => void }[] = [];
  return {
    deps: {
      now: () => now,
      setTimer: (fn: () => void, ms: number) => {
        const t = { at: now + ms, fn };
        timers.push(t);
        return t;
      },
      clearTimer: (h: unknown) => {
        timers = timers.filter((t) => t !== h);
      },
    },
    advance(ms: number) {
      now += ms;
      for (const t of [...timers].sort((a, b) => a.at - b.at)) {
        if (t.at > now) continue;
        timers = timers.filter((x) => x !== t);
        t.fn();
      }
    },
    pending: () => timers.length,
  };
}

describe('anim engine', () => {
  const base = startedGame(3);

  it('the first feed is history; later live events play and are counted', () => {
    const clock = fakeClock();
    const engine = createAnimEngine(clock.deps);
    expect(engine.feed('g', base.events, 0)).toEqual([]);
    const hit = play([lifeDraft(2, -4)], base);
    const started = engine.feed('g', hit.events, 0);
    expect(started.map((m) => m.kind)).toEqual(['life']);
    expect(engine.store.getState().running).toHaveLength(1);
    expect(engine.store.getState().played).toEqual({ life: 1 });
    // Same log again: nothing new, nothing counted twice.
    expect(engine.feed('g', hit.events, 0)).toEqual([]);
    expect(engine.store.getState().played).toEqual({ life: 1 });
  });

  it('drops finished animations on a timer and stops when idle', () => {
    const clock = fakeClock();
    const engine = createAnimEngine(clock.deps);
    engine.feed('g', base.events, 0);
    const ko = play([lifeDraft(2, -2), eliminateDraft(3, 'life', null, TABLE_ACTOR)], base);
    engine.feed('g', ko.events, 0);
    expect(engine.store.getState().running.map((a) => a.kind)).toEqual(['life', 'defeat']);
    clock.advance(DURATION_MS.life);
    expect(engine.store.getState().running.map((a) => a.kind)).toEqual(['defeat']);
    clock.advance(DURATION_MS.defeat);
    expect(engine.store.getState().running).toEqual([]);
    expect(clock.pending()).toBe(0);
  });

  it('a catch-up (quietSeq) plays nothing', () => {
    const clock = fakeClock();
    const engine = createAnimEngine(clock.deps);
    engine.feed('g', base.events, 0);
    const caught = play([eliminateDraft(2, 'poison', null, TABLE_ACTOR)], base);
    expect(engine.feed('g', caught.events, caught.events.length)).toEqual([]);
    expect(engine.store.getState().played).toEqual({});
  });

  it('dispose clears the timer', () => {
    const clock = fakeClock();
    const engine = createAnimEngine(clock.deps);
    engine.feed('g', base.events, 0);
    engine.feed('g', play([lifeDraft(1, 3)], base).events, 0);
    expect(clock.pending()).toBe(1);
    engine.dispose();
    expect(clock.pending()).toBe(0);
    engine.dispose();
  });
});
