/**
 * A simulated network of room nodes for tests (not used by the app): a shared fake clock,
 * per-link connectivity (partitions, dead devices) and seeded faults (dropped, duplicated,
 * delayed and reordered messages). Messages go through JSON and `parseMessage`, like the wire.
 */
import { parseMessage, type RoomMessage } from './messages';
import { RoomNode, type Effect, type Notice, type Self } from './node';
import type { DeviceId, DeviceRole } from './types';

export type Faults = {
  /** Chance that a message is lost. */
  drop: number;
  /** Chance that a message arrives twice. */
  duplicate: number;
  /** Largest extra delay in ms (uniform); 0 keeps per-link order. */
  maxDelay: number;
};

export const NO_FAULTS: Faults = { drop: 0, duplicate: 0, maxDelay: 0 };

type InFlight = { at: number; order: number; from: DeviceId; to: DeviceId; data: string };

/** A small seeded PRNG (mulberry32), so a failing case can be replayed. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class TestNet {
  now = 1_000_000;
  faults: Faults = NO_FAULTS;
  readonly nodes = new Map<DeviceId, RoomNode>();
  readonly notices = new Map<DeviceId, Notice[]>();
  readonly effects = new Map<DeviceId, Effect[]>();
  /** What a store reading the view on every `change` effect saw: [seq, quietSeq]. */
  readonly seen = new Map<DeviceId, [number, number][]>();
  /** Messages each node received (after faults), for assertions. */
  readonly received = new Map<DeviceId, RoomMessage[]>();
  private readonly down = new Set<DeviceId>();
  private readonly cut = new Set<string>();
  private queue: InFlight[] = [];
  private order = 0;
  private ids = 0;
  readonly random: () => number;

  constructor(seed = 1) {
    this.random = seeded(seed);
  }

  add(id: DeviceId, role: DeviceRole = 'player', name = id): RoomNode {
    const self: Self = { id, name, role };
    this.down.delete(id);
    this.notices.set(id, []);
    this.effects.set(id, []);
    this.seen.set(id, []);
    this.received.set(id, []);
    const node = new RoomNode(self, {
      send: (message, to) => this.send(id, message, to),
      emit: (effect) => {
        this.effects.get(id)?.push(effect);
        if (effect.type === 'notice') this.notices.get(id)?.push(effect.notice);
        if (effect.type === 'change') {
          const view = (this.nodes.get(id) as RoomNode).view();
          this.seen.get(id)?.push([view.game.seq, view.quietSeq]);
        }
      },
      newId: () => `${id}-${String(++this.ids).padStart(6, '0')}`,
      random: this.random,
    });
    this.nodes.set(id, node);
    return node;
  }

  node(id: DeviceId): RoomNode {
    const node = this.nodes.get(id);
    if (node === undefined) throw new Error(`no node ${id}`);
    return node;
  }

  private key(a: DeviceId, b: DeviceId): string {
    return a < b ? `${a}|${b}` : `${b}|${a}`;
  }

  linked(a: DeviceId, b: DeviceId): boolean {
    return !this.down.has(a) && !this.down.has(b) && !this.cut.has(this.key(a, b));
  }

  /** Takes a device off the network (its node keeps running, like a phone without signal). */
  disconnect(id: DeviceId): void {
    this.down.add(id);
    this.queue = this.queue.filter((m) => m.from !== id && m.to !== id);
  }

  reconnect(id: DeviceId): void {
    if (!this.nodes.has(id)) return;
    this.down.delete(id);
    for (const [other] of this.nodes) {
      if (other !== id && this.linked(id, other)) {
        this.node(other).peerJoined(this.now);
        this.node(id).peerJoined(this.now);
      }
    }
  }

  /** Cuts or restores the link between two devices. */
  setLink(a: DeviceId, b: DeviceId, up: boolean): void {
    if (up) this.cut.delete(this.key(a, b));
    else this.cut.add(this.key(a, b));
  }

  /** Kills a device for good: off the network and never ticked again. */
  kill(id: DeviceId): void {
    this.disconnect(id);
    this.nodes.delete(id);
  }

  private send(from: DeviceId, message: RoomMessage, to: DeviceId | null): void {
    const data = JSON.stringify(message);
    const targets = to === null ? [...this.nodes.keys()].filter((id) => id !== from) : [to];
    for (const target of targets) {
      if (!this.nodes.has(target) || !this.linked(from, target)) continue;
      if (this.random() < this.faults.drop) continue;
      const copies = this.random() < this.faults.duplicate ? 2 : 1;
      for (let i = 0; i < copies; i++) {
        const delay =
          this.faults.maxDelay > 0 ? Math.floor(this.random() * this.faults.maxDelay) : 0;
        this.queue.push({ at: this.now + delay, order: ++this.order, from, to: target, data });
      }
    }
  }

  /** Delivers every message that is due (including ones sent while delivering). */
  flush(): void {
    for (let guard = 0; guard < 100_000; guard++) {
      const due = this.queue
        .filter((m) => m.at <= this.now)
        .sort((a, b) => a.at - b.at || a.order - b.order);
      const next = due[0];
      if (next === undefined) return;
      this.queue = this.queue.filter((m) => m !== next);
      // Killed devices leave no messages in the queue (see disconnect), so the target exists.
      const node = this.nodes.get(next.to) as RoomNode;
      if (!this.linked(next.from, next.to)) continue;
      const message = parseMessage(JSON.parse(next.data));
      if (message === null) throw new Error(`invalid message ${next.data}`);
      this.received.get(next.to)?.push(message);
      node.receive(message, this.now);
    }
    throw new Error('message storm');
  }

  /** Advances the clock in steps of `step` ms, ticking every node and delivering messages. */
  run(ms: number, step = 250): void {
    const end = this.now + ms;
    while (this.now < end) {
      this.now = Math.min(end, this.now + step);
      this.flush();
      for (const node of [...this.nodes.values()]) node.tick(this.now);
      this.flush();
    }
  }

  /** Creates a room hosted by `host` and lets `guests` join (players claim seats in order). */
  room(host: DeviceId, guests: readonly { id: DeviceId; role?: DeviceRole }[]): void {
    this.add(host).create(this.now);
    this.run(2000);
    for (const g of guests) this.add(g.id, g.role ?? 'player').join(this.now);
    this.run(1000);
  }

  hosts(): DeviceId[] {
    return [...this.nodes.values()].filter((n) => n.isHost).map((n) => n.self.id);
  }
}
