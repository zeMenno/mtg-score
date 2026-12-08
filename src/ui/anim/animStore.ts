/**
 * The animations running on this device. `feed` is called with the board store's confirmed log
 * whenever it changes; the cursor (src/core/anim/cursor.ts) decides what is new and live, the
 * schedule (src/core/anim/schedule.ts) when each moment plays. Finished animations are dropped on
 * a timer, so components only render what runs now.
 */
import { createStore, type StoreApi } from 'zustand/vanilla';
import { advance, cursorAt, type AnimCursor } from '../../core/anim/cursor';
import type { MomentKind, Played } from '../../core/anim/moments';
import { nextEnd, schedule, type Scheduled } from '../../core/anim/schedule';
import type { GameEvent } from '../../core/game/types';

export type AnimState = {
  running: readonly Scheduled[];
  /** How many moments of each kind this device has played (shown to e2e tests). */
  played: Readonly<Partial<Record<MomentKind, number>>>;
};

export type AnimDeps = {
  now: () => number;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
};

export type AnimEngine = {
  store: StoreApi<AnimState>;
  /** Feeds the confirmed log; returns the moments that start playing now. */
  feed: (gameId: string | null, events: readonly GameEvent[], quietSeq: number) => Played[];
  dispose: () => void;
};

export function createAnimEngine(deps: AnimDeps): AnimEngine {
  const store = createStore<AnimState>()(() => ({ running: [], played: {} }));
  let cursor: AnimCursor | null = null;
  let timer: unknown = null;

  const arm = () => {
    if (timer !== null) deps.clearTimer(timer);
    timer = null;
    const end = nextEnd(store.getState().running);
    if (end === null) return;
    timer = deps.setTimer(
      () => {
        timer = null;
        store.setState({ running: schedule(store.getState().running, [], deps.now()) });
        arm();
      },
      Math.max(0, end - deps.now()),
    );
  };

  const feed: AnimEngine['feed'] = (gameId, events, quietSeq) => {
    if (cursor === null) {
      // Whatever is there when the view opens is history: jump to it.
      cursor = cursorAt(gameId, events);
      return [];
    }
    const result = advance(cursor, gameId, events, quietSeq);
    cursor = result.cursor;
    if (result.moments.length === 0) return [];
    const { running, played } = store.getState();
    const counts = { ...played };
    for (const m of result.moments) counts[m.kind] = (counts[m.kind] ?? 0) + 1;
    store.setState({ running: schedule(running, result.moments, deps.now()), played: counts });
    arm();
    return result.moments;
  };

  return {
    store,
    feed,
    dispose: () => {
      if (timer !== null) deps.clearTimer(timer);
      timer = null;
    },
  };
}
