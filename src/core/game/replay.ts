/**
 * Rebuilding state from the log, with snapshots so long games load instantly:
 * `replayFrom(snapshotAt(k), log.slice(k))` equals `replay(log)` for every cut point k.
 */
import { applyEvent } from './reducer';
import { STATE_VERSION, initialState, type GameState } from './state';
import type { GameEvent } from './types';

/** A snapshot is stored every this many events. */
export const SNAPSHOT_INTERVAL = 50;

export type Snapshot = { version: number; seq: number; state: GameState };

export function replay(events: readonly GameEvent[]): GameState {
  return events.reduce(applyEvent, initialState());
}

/** Continues from a snapshot with the events after it (seqs snapshot.seq + 1 …). */
export function replayFrom(snapshot: Snapshot, tail: readonly GameEvent[]): GameState {
  return tail.reduce(applyEvent, snapshot.state);
}

export function shouldSnapshot(seq: number): boolean {
  return seq > 0 && seq % SNAPSHOT_INTERVAL === 0;
}

export function takeSnapshot(state: GameState): Snapshot {
  return { version: STATE_VERSION, seq: state.seq, state };
}

/** A stored snapshot can be used when it was written by this state version and is consistent. */
export function isUsableSnapshot(snapshot: Snapshot): boolean {
  // Stored data may come from another app version than the types say.
  const stateVersion: number = snapshot.state.version;
  return (
    snapshot.version === STATE_VERSION &&
    stateVersion === STATE_VERSION &&
    snapshot.state.seq === snapshot.seq
  );
}

/**
 * Restores state from the full log, starting at the newest usable snapshot when there is one.
 * Snapshots newer than the log (a write that only half happened) are ignored.
 */
export function restore(events: readonly GameEvent[], snapshots: readonly Snapshot[]): GameState {
  const lastSeq = events.length;
  const best = snapshots
    .filter((s) => isUsableSnapshot(s) && s.seq <= lastSeq && s.seq > 0)
    .reduce<Snapshot | null>((a, b) => (a === null || b.seq > a.seq ? b : a), null);
  if (best === null) return replay(events);
  return replayFrom(best, events.slice(best.seq));
}
