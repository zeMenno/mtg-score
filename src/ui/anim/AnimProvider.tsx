import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { vibration } from '../../core/anim/schedule';
import type { Played } from '../../core/anim/moments';
import type { SeatId } from '../../core/game/types';
import { useSettings } from '../../store/settings';
import type { GameStore } from '../../store/game';
import { GameStoreContext } from '../board/gameStore';
import { createAnimEngine } from './animStore';
import { AnimContext } from './context';
import { playSound, soundFor, vibrate } from './feedback';
import { AnimOverlay } from './AnimOverlay';
import { HeartbeatSound } from './HeartbeatSound';

/** Vibration and sound for moments that just started (each exactly once). */
function feedback(moments: readonly Played[], ownSeat: SeatId | null): void {
  const { vibration: vibrateOn, sound } = useSettings.getState();
  for (const m of moments) {
    if (vibrateOn) {
      const pattern = vibration(m, ownSeat);
      if (pattern !== null) vibrate(pattern);
    }
    if (sound) {
      const kind = soundFor(m, ownSeat);
      if (kind !== null) playSound(kind);
    }
  }
}

/** How many moments of each kind played here (a test seam: e2e checks "exactly once"). */
function AnimStats() {
  const { store } = useContext(AnimContext);
  const played = useStore(store, (s) => s.played);
  const data = Object.fromEntries(
    Object.entries(played).map(([kind, count]) => [`data-${kind}`, String(count)]),
  );
  return <span hidden data-testid="anim-stats" {...data} />;
}

/**
 * Plays the animations of the game in the nearest board store (the device's own game, or a
 * room's): live events only, each once. Wraps a game view (board, phone, TV, spectator).
 */
export function AnimProvider({
  ownSeat = null,
  children,
}: {
  ownSeat?: SeatId | null;
  children: ReactNode;
}) {
  const board = useContext(GameStoreContext);
  const [engine] = useState(() => {
    const created = createAnimEngine({
      now: () => Date.now(),
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    });
    // The game as it is now is history; feeding it here (not in an effect) means the first
    // render already knows which seats are out.
    const s = board.getState();
    created.feed(s.gameId, s.events, s.quietSeq);
    return created;
  });
  const own = useRef(ownSeat);
  useEffect(() => {
    own.current = ownSeat;
  }, [ownSeat]);

  useEffect(() => {
    const feed = (s: GameStore) => {
      const started = engine.feed(s.gameId, s.events, s.quietSeq);
      if (started.length > 0) feedback(started, own.current);
    };
    feed(board.getState());
    return board.subscribe(feed);
  }, [board, engine]);

  useEffect(() => () => engine.dispose(), [engine]);

  const value = useMemo(() => ({ store: engine.store, ownSeat }), [engine, ownSeat]);
  return (
    <AnimContext.Provider value={value}>
      {children}
      <AnimOverlay />
      <AnimStats />
      {ownSeat !== null && <HeartbeatSound seat={ownSeat} />}
    </AnimContext.Provider>
  );
}
