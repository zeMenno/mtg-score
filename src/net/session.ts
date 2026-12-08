/**
 * A room session on this device: runs a `RoomNode` (src/core/room) over a `Transport`, ticks it,
 * follows the network (offline → leave and keep playing locally; online → rejoin and catch up)
 * and the page visibility (a phone waking up catches up), and stores the room's log and meta.
 *
 * Framework-free: the clock, timers, network/visibility events and storage are injected, so it
 * is unit-tested with in-memory transports (src/net/memory.ts).
 */
import type { EventDraft } from '../core/game/log';
import type { SeatId } from '../core/game/types';
import {
  parseMessage,
  type JsonValue,
  type LobbyOp,
  type RoomMessage,
} from '../core/room/messages';
import { RoomNode, type Effect, type Notice, type Self } from '../core/room/node';
import type { RoomStorage } from '../core/room/storage';
import type { DeviceId, PermissionMode } from '../core/room/types';
import type { PeerId, Transport, TransportFactory, Unsubscribe } from './transport';

/** How often the node is ticked. */
export const TICK_MS = 250;
/** How many room numbers a creator tries before giving up. */
export const MAX_CREATE_ATTEMPTS = 8;

export interface SessionEnv {
  now(): number;
  /** Calls `fn` every `ms` until the returned function is called. */
  every(ms: number, fn: () => void): () => void;
  online(): boolean;
  /** Network and visibility changes. */
  watch(handlers: { online(): void; offline(): void; visible(): void }): Unsubscribe;
  random(): number;
  newId(): string;
}

export type SessionOptions = {
  /** The room to join, or null to create a new one. */
  room: string | null;
  self: Self;
  transport: TransportFactory;
  storage: RoomStorage;
  env: SessionEnv;
  /** A stored room is resumed only when it was saved this recently (numbers get reused). */
  resumeWithinMs?: number;
  /** Test seam: room numbers to try first when creating. */
  forcedNumber?: () => string | null;
};

export type SessionPhase =
  /** Creating: trying room numbers. */
  | 'creating'
  /** Joining or connected (see the node's status). */
  | 'running'
  /** Creating failed: every number tried was taken. */
  | 'failed'
  | 'closed';

export const RESUME_WITHIN_MS = 12 * 60 * 60 * 1000;

/** A random 6-digit room number (leading zeros allowed). */
export function randomRoomNumber(random: () => number): string {
  return String(Math.floor(random() * 1_000_000) % 1_000_000).padStart(6, '0');
}

export class RoomSession {
  phase: SessionPhase = 'creating';
  /** The room number (while creating: the number being tried). */
  room: string;
  node: RoomNode;
  private transport: Transport | null = null;
  private readonly opts: SessionOptions;
  private readonly listeners = new Set<() => void>();
  private readonly noticeListeners = new Set<(notice: Notice) => void>();
  private readonly privateListeners = new Set<
    (from: DeviceId, channel: string, payload: JsonValue) => void
  >();
  private readonly peerOf = new Map<DeviceId, PeerId>();
  private stops: (() => void)[] = [];
  private transportStops: Unsubscribe[] = [];
  private attempts = 0;
  /** Time-dependent flags last reported, to notify listeners when they flip. */
  private flags = '';

  constructor(opts: SessionOptions) {
    this.opts = opts;
    this.room = opts.room ?? this.pickNumber();
    this.node = this.newNode();
  }

  private pickNumber(): string {
    return this.opts.forcedNumber?.() ?? randomRoomNumber(() => this.opts.env.random());
  }

  private newNode(): RoomNode {
    return new RoomNode(this.opts.self, {
      send: (message, to) => this.send(message, to),
      emit: (effect) => this.onEffect(effect),
      newId: () => this.opts.env.newId(),
      random: () => this.opts.env.random(),
    });
  }

  // ---- Lifecycle ----

  async start(): Promise<void> {
    const { env } = this.opts;
    this.stops.push(
      env.every(TICK_MS, () => this.tick()),
      env.watch({
        online: () => this.setOnline(true),
        offline: () => this.setOnline(false),
        visible: () => this.node.wake(env.now()),
      }),
    );
    if (this.opts.room === null) {
      this.attempts = 1;
      this.connect();
      this.node.create(env.now());
      this.changed();
      return;
    }
    this.phase = 'running';
    const stored = await this.opts.storage.load(this.room);
    if (this.closed()) return;
    const fresh =
      stored !== null &&
      env.now() - stored.savedAt <= (this.opts.resumeWithinMs ?? RESUME_WITHIN_MS);
    this.connect();
    if (fresh && stored.meta.hostId === this.opts.self.id) {
      this.node.resumeHost(env.now(), stored);
    } else {
      this.node.join(env.now(), fresh ? stored : null);
    }
    if (!env.online()) this.setOnline(false);
    this.changed();
  }

  private closed(): boolean {
    return this.phase === 'closed';
  }

  close(): void {
    this.phase = 'closed';
    this.disconnect();
    for (const stop of this.stops) stop();
    this.stops = [];
    this.changed();
  }

  private connect(): void {
    const transport = this.opts.transport(this.room);
    this.transport = transport;
    this.transportStops = [
      transport.onMessage((data, from) => this.receive(data, from)),
      transport.onPeerJoin(() => this.node.peerJoined(this.opts.env.now())),
      transport.onPeerLeave((peer) => {
        for (const [device, p] of this.peerOf) if (p === peer) this.peerOf.delete(device);
        this.changed();
      }),
    ];
    transport.join();
  }

  private disconnect(): void {
    for (const stop of this.transportStops) stop();
    this.transportStops = [];
    this.transport?.leave();
    this.transport = null;
    this.peerOf.clear();
  }

  private setOnline(online: boolean): void {
    if (this.phase !== 'running') return;
    if (online) {
      if (this.transport === null) this.connect();
    } else {
      this.disconnect();
    }
    this.node.setOnline(online, this.opts.env.now());
  }

  private tick(): void {
    const now = this.opts.env.now();
    this.node.tick(now);
    const flags = `${this.node.reconnecting(now)}|${this.node.joinTimedOut(now)}`;
    if (flags !== this.flags) {
      this.flags = flags;
      this.changed();
    }
  }

  // ---- Messages ----

  private receive(data: unknown, from: PeerId): void {
    const message = parseMessage(data);
    if (message === null) return;
    this.peerOf.set(message.from, from);
    this.node.receive(message, this.opts.env.now());
  }

  private send(message: RoomMessage, to: DeviceId | null): void {
    const transport = this.transport;
    if (transport === null) return;
    if (to === null) {
      transport.send(message);
      return;
    }
    const peer = this.peerOf.get(to);
    if (peer !== undefined) transport.send(message, peer);
    // Not mapped yet (just reconnected): everyone gets it and the others ignore it — except
    // private messages, which only ever go to their device.
    else if (message.kind !== 'private') transport.send(message);
  }

  private onEffect(effect: Effect): void {
    const { storage, env } = this.opts;
    switch (effect.type) {
      case 'log': {
        const { gameId, events } = effect;
        if (effect.mode === 'replace') storage.replace(this.room, gameId, events, this.node.state);
        else if (gameId !== null) storage.append(this.room, gameId, events, this.node.state);
        if (this.node.meta !== null) {
          storage.saveMeta(this.room, this.node.meta, this.node.gameId, env.now());
        }
        return;
      }
      case 'meta':
        if (this.node.status === 'connected') this.phase = 'running';
        storage.saveMeta(this.room, effect.meta, this.node.gameId, env.now());
        return;
      case 'notice':
        if (effect.notice.kind === 'occupied') {
          this.retryCreate();
          return;
        }
        if (effect.notice.kind === 'denied') this.disconnect();
        for (const listener of [...this.noticeListeners]) listener(effect.notice);
        return;
      case 'private':
        for (const listener of [...this.privateListeners]) {
          listener(effect.from, effect.channel, effect.payload);
        }
        return;
      case 'change':
        this.changed();
        return;
    }
  }

  /** The number was taken: try another one. */
  private retryCreate(): void {
    this.disconnect();
    if (this.attempts >= MAX_CREATE_ATTEMPTS) {
      this.phase = 'failed';
      this.changed();
      return;
    }
    this.attempts++;
    this.room = this.pickNumber();
    this.node = this.newNode();
    this.connect();
    this.node.create(this.opts.env.now());
    this.changed();
  }

  // ---- Listeners ----

  subscribe(listener: () => void): Unsubscribe {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onNotice(listener: (notice: Notice) => void): Unsubscribe {
    this.noticeListeners.add(listener);
    return () => this.noticeListeners.delete(listener);
  }

  onPrivate(listener: (from: DeviceId, channel: string, payload: JsonValue) => void): Unsubscribe {
    this.privateListeners.add(listener);
    return () => this.privateListeners.delete(listener);
  }

  private changed(): void {
    for (const listener of [...this.listeners]) listener();
  }

  // ---- Actions (forwarded to the node) ----

  now(): number {
    return this.opts.env.now();
  }

  submit(drafts: readonly EventDraft[]): boolean {
    return this.node.submit(drafts, this.now());
  }

  submitIds(drafts: readonly EventDraft[]): string[] | null {
    return this.node.submitIds(drafts, this.now());
  }

  request(op: LobbyOp): void {
    this.node.request(op);
  }

  setSeatCount(count: number): boolean {
    return this.node.setSeatCount(count);
  }

  moveSeat(key: string, to: number): boolean {
    return this.node.moveSeat(key, to);
  }

  setStartingLife(life: number): boolean {
    return this.node.setStartingLife(life);
  }

  setLocked(locked: boolean): boolean {
    return this.node.setLocked(locked);
  }

  setMode(mode: PermissionMode): boolean {
    return this.node.setMode(mode);
  }

  setFirst(first: SeatId | null): boolean {
    return this.node.setFirst(first);
  }

  pickFirst(): SeatId | null {
    return this.node.pickFirst();
  }

  kick(id: DeviceId): boolean {
    return this.node.kick(id);
  }

  startGame(): boolean {
    return this.node.startGame(this.now());
  }

  backToLobby(): boolean {
    return this.node.backToLobby();
  }

  sendPrivate(to: DeviceId, channel: string, payload: JsonValue): void {
    this.node.sendPrivate(to, channel, payload);
  }

  /** Devices heard from recently (for "connected" dots). */
  connectedDevices(): Set<DeviceId> {
    const now = this.now();
    const ids = this.node.meta?.devices.map((d) => d.id) ?? [];
    return new Set(ids.filter((id) => this.node.isConnected(id, now)));
  }
}
