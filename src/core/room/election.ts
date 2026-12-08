/**
 * Host handover (docs/SPEC.md → Reconnect and host handover): when the host has been silent for
 * 6 s, the connected player device with the highest seq takes over, ties broken by the lowest
 * device id, with epoch + 1. If two hosts meet, the higher epoch wins; at the same epoch (two
 * claims at once) the lowest device id wins, so every device picks the same host and the choice
 * does not flip as the logs grow.
 */
import type { DeviceId } from './types';

/** The host sends a heartbeat this often; guests send their presence this often. */
export const HEARTBEAT_MS = 2000;
/** No heartbeat for this long: the host is gone. */
export const HOST_TIMEOUT_MS = 6000;
/** A peer heard within this long counts as connected (one missed beat of slack). */
export const PEER_FRESH_MS = 3000;

export type Candidate = { id: DeviceId; seq: number };

/** Whether `a` ranks before `b`: highest seq, then lowest device id. */
export function ranksBefore(a: Candidate, b: Candidate): boolean {
  if (a.seq !== b.seq) return a.seq > b.seq;
  return a.id < b.id;
}

/** The device that should take over, or null without candidates. */
export function electionWinner(candidates: readonly Candidate[]): DeviceId | null {
  let best: Candidate | null = null;
  for (const c of candidates) if (best === null || ranksBefore(c, best)) best = c;
  return best?.id ?? null;
}

export type HostClaim = { id: DeviceId; epoch: number };

/** Whether host claim `a` beats `b`: higher epoch, then the lower device id. */
export function claimBeats(a: HostClaim, b: HostClaim): boolean {
  if (a.epoch !== b.epoch) return a.epoch > b.epoch;
  return a.id < b.id;
}
