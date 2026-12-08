/**
 * A short fingerprint of a log (FNV-1a over every seq, id and type), so devices and tests can
 * compare logs cheaply: equal hashes mean the same events in the same order.
 */
import type { GameEvent } from '../game/types';

export function logHash(events: readonly GameEvent[]): string {
  let h = 0x811c9dc5;
  for (const e of events) {
    const text = `${e.seq}|${e.id}|${e.type};`;
    for (let i = 0; i < text.length; i++) {
      h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
    }
  }
  return `${events.length}-${h.toString(16).padStart(8, '0')}`;
}
