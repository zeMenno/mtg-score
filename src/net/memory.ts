/**
 * In-memory transports for unit tests: every transport created by one hub for the same room
 * sees the others. Delivery is asynchronous (a microtask), like a real network; messages are
 * copied through JSON. `cut` and `heal` simulate a peer losing its connections.
 */
import { Listeners, type PeerId, type Transport } from './transport';

type Member = {
  id: PeerId;
  room: string;
  message: Listeners<[unknown, PeerId]>;
  join: Listeners<[PeerId]>;
  leave: Listeners<[PeerId]>;
};

export class MemoryHub {
  private readonly members = new Map<PeerId, Member>();
  private readonly cutOff = new Set<PeerId>();
  private count = 0;

  /** Every message sent through the hub (for assertions). */
  readonly log: { from: PeerId; to: PeerId; data: unknown }[] = [];

  private inRoom(room: string): Member[] {
    return [...this.members.values()].filter((m) => m.room === room && !this.cutOff.has(m.id));
  }

  transport(room: string): Transport {
    const id = `peer${++this.count}`;
    const member: Member = {
      id,
      room,
      message: new Listeners(),
      join: new Listeners(),
      leave: new Listeners(),
    };
    const deliver = (to: Member, data: unknown) => {
      const copy: unknown = JSON.parse(JSON.stringify(data));
      this.log.push({ from: id, to: to.id, data: copy });
      queueMicrotask(() => {
        if (this.members.get(to.id) === to && this.members.get(id) === member) {
          if (!this.cutOff.has(id) && !this.cutOff.has(to.id)) to.message.emit(copy, id);
        }
      });
    };
    return {
      join: () => {
        if (this.members.get(id) === member) return;
        const others = this.inRoom(room);
        this.members.set(id, member);
        if (this.cutOff.has(id)) return;
        for (const other of others) {
          other.join.emit(id);
          member.join.emit(other.id);
        }
      },
      leave: () => {
        if (this.members.get(id) !== member) return;
        this.members.delete(id);
        for (const other of this.inRoom(room)) other.leave.emit(id);
      },
      send: (data, to) => {
        if (this.members.get(id) !== member || this.cutOff.has(id)) return;
        for (const other of this.inRoom(room)) {
          if (other.id !== id && (to === undefined || other.id === to)) deliver(other, data);
        }
      },
      onMessage: (handler) => member.message.add(handler),
      onPeerJoin: (handler) => member.join.add(handler),
      onPeerLeave: (handler) => member.leave.add(handler),
      peers: () =>
        this.members.get(id) === member && !this.cutOff.has(id)
          ? this.inRoom(room).flatMap((m) => (m.id === id ? [] : [m.id]))
          : [],
    };
  }

  /** The peer loses every connection (others see it leave). */
  cut(peer: PeerId): void {
    const member = this.members.get(peer);
    if (member === undefined || this.cutOff.has(peer)) return;
    const others = this.inRoom(member.room).filter((m) => m.id !== peer);
    this.cutOff.add(peer);
    for (const other of others) {
      other.leave.emit(peer);
      member.leave.emit(other.id);
    }
  }

  /** The peer's connections come back. */
  heal(peer: PeerId): void {
    if (!this.cutOff.delete(peer)) return;
    const member = this.members.get(peer);
    if (member === undefined) return;
    for (const other of this.inRoom(member.room)) {
      if (other.id === peer) continue;
      other.join.emit(peer);
      member.join.emit(other.id);
    }
  }
}
