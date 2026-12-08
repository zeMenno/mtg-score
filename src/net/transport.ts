/**
 * The transport a room runs over: a group of peers that can send each other JSON messages.
 * `TrysteroTransport` (WebRTC, signalling over Nostr) is the real one; `MemoryHub` connects
 * transports in memory for tests. The room protocol (src/core/room) never sees which one it is.
 */

/** A transport-level peer (one browser tab in the room). */
export type PeerId = string;

export type Unsubscribe = () => void;

export interface Transport {
  /** Joins the room (again, after `leave`). */
  join(): void;
  /** Leaves the room: connections close, nothing more is received. */
  leave(): void;
  /** Sends to one peer, or to every peer (`to` omitted). */
  send(data: unknown, to?: PeerId): void;
  onMessage(handler: (data: unknown, from: PeerId) => void): Unsubscribe;
  onPeerJoin(handler: (peer: PeerId) => void): Unsubscribe;
  onPeerLeave(handler: (peer: PeerId) => void): Unsubscribe;
  /** Peers currently connected. */
  peers(): PeerId[];
}

/** Creates the transport for a room number. */
export type TransportFactory = (room: string) => Transport;

/** A tiny listener list. */
export class Listeners<A extends unknown[]> {
  private readonly handlers = new Set<(...args: A) => void>();

  add(handler: (...args: A) => void): Unsubscribe {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  emit(...args: A): void {
    for (const handler of [...this.handlers]) handler(...args);
  }
}
