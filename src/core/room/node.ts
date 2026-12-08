/**
 * One device in a room: the protocol state machine (docs/SPEC.md → P2P rooms).
 *
 * Framework-free and deterministic: it is driven by method calls (messages received, local
 * actions, network changes) and `tick(now)` with the device's clock, and it talks to the outside
 * only through `RoomPorts` (send a message, report an effect). Transports, timers, IndexedDB and
 * React live outside (src/net, src/store); tests drive many nodes over a simulated network.
 *
 * Roles:
 * - Host: gives every accepted intent the next seq (one total order), checks permissions and the
 *   reducer, broadcasts `event`s, answers `hello` with a snapshot (whole log or only what is
 *   missing), owns the room meta, and sends a heartbeat every 2 s.
 * - Guest: keeps a confirmed log (host events only) plus its own pending intents, shown
 *   optimistically on top; resends them until the host answers; catches up when the heartbeat
 *   shows it is behind; elects a new host when the host is silent for 6 s.
 */
import type { EventDraft, UnsequencedEvent } from '../game/log';
import { prepareEvent } from '../game/log';
import { applyEvent, checkEvent, type RejectionCode } from '../game/reducer';
import { initialState, type GameState } from '../game/state';
import type { GameEvent, SeatId } from '../game/types';
import {
  HEARTBEAT_MS,
  HOST_TIMEOUT_MS,
  PEER_FRESH_MS,
  claimBeats,
  electionWinner,
  type Candidate,
} from './election';

import {
  applyLobbyOp,
  createMeta,
  deviceOf,
  kick as kickDevice,
  moveSeat as moveLobbySeat,
  pickFirst,
  seatOfDevice,
  setFirst,
  setGame,
  setLocked,
  setMode,
  setSeatCount,
  setStartingLife,
  startDrafts,
  upsertDevice,
  withHost,
} from './lobby';
import {
  PROTOCOL_VERSION,
  type JsonValue,
  type LobbyOp,
  type MessageOf,
  type RejectReason,
  type RoomMessage,
} from './messages';
import { actorFor, checkPermission } from './permissions';
import type { DeviceId, DeviceRole, PermissionMode, Requester, RoomMeta } from './types';

/** How long a new host listens for an existing one before claiming a room number. */
export const PROBE_MS = 1500;
/** A guest that has not been let in after this long sees "join via the shared screen instead". */
export const JOIN_TIMEOUT_MS = 8000;
/** Unanswered intents are sent again after this long. */
export const RESEND_MS = 3000;
/** Catch-up requests are sent at most this often. */
export const SYNC_THROTTLE_MS = 1000;

type Body<K extends RoomMessage['kind']> = Omit<MessageOf<K>, 'v' | 'from' | 'epoch'>;

export type Notice =
  | { kind: 'rejected'; id: string; reason: RejectReason; type: string | null }
  | { kind: 'lobbyRejected'; reason: RejectReason }
  | { kind: 'denied'; reason: 'locked' | 'kicked' }
  | { kind: 'occupied' }
  | { kind: 'hostChanged'; hostId: DeviceId; self: boolean };

export type Effect =
  /** The confirmed log changed: new events at the end, or a whole new log (`replace`). */
  | { type: 'log'; mode: 'append' | 'replace'; gameId: string | null; events: readonly GameEvent[] }
  | { type: 'meta'; meta: RoomMeta }
  | { type: 'notice'; notice: Notice }
  | { type: 'private'; from: DeviceId; channel: string; payload: JsonValue }
  /** Anything visible changed (status, pending intents, peers …). */
  | { type: 'change' };

export type RoomPorts = {
  /** Sends a message to one device, or to everyone (`to` = null). */
  send: (message: RoomMessage, to: DeviceId | null) => void;
  emit: (effect: Effect) => void;
  /** A new unique id (ULID) for events and requests. */
  newId: () => string;
  /** Uniform randomness in [0, 1) (first-player pick). */
  random: () => number;
};

export type Self = { id: DeviceId; name: string; role: DeviceRole };

export type NodeStatus =
  /** Listening whether the room number is free before hosting it. */
  | 'probing'
  /** Saying hello until the host lets this device in. */
  | 'joining'
  | 'connected'
  /** The host refused (locked room, kicked). */
  | 'denied';

type PeerInfo = {
  role: DeviceRole;
  seq: number;
  gameId: string | null;
  epoch: number;
  lastHeard: number;
  /** The peer still hears the host (from its presence). */
  hostOk: boolean;
};

type Pending = { intent: UnsequencedEvent; sentAt: number };

/** A stored room game to resume after a reload. */
export type Stored = { meta: RoomMeta; gameId: string | null; events: readonly GameEvent[] };

export type RoomView = {
  /** Confirmed state plus this device's pending intents. */
  game: GameState;
  /** The confirmed log. */
  events: readonly GameEvent[];
  pending: readonly UnsequencedEvent[];
  /**
   * Events up to this seq arrived all at once (a reload, a snapshot or catch-up, a pushed or
   * swapped log), not live: animations skip them (src/core/anim/cursor.ts).
   */
  quietSeq: number;
};

function rebuild(events: readonly GameEvent[]): GameState {
  return events.reduce(applyEvent, initialState());
}

function stripSeq(event: GameEvent): UnsequencedEvent {
  const { seq: _seq, byHost: _byHost, ...rest } = event;
  return rest;
}

export class RoomNode {
  readonly self: Self;
  private readonly ports: RoomPorts;

  status: NodeStatus;
  deniedReason: 'locked' | 'kicked' | null = null;
  meta: RoomMeta | null = null;
  /** The host as this device knows it (may be ahead of `meta` right after a handover). */
  hostId: DeviceId | null = null;
  epoch = 0;
  online = true;

  gameId: string | null = null;
  events: GameEvent[] = [];
  state: GameState = initialState();
  private pending: Pending[] = [];
  /** Events this device authored (re-submitted if a new host's log lost them). */
  private readonly authored = new Set<string>();
  /** Events that arrived ahead of a gap, by seq (with the id of the event before, if known). */
  private readonly buffer = new Map<number, { event: GameEvent; prev?: string | null }>();
  /** Host: event id → seq, so a resent intent gets the same answer. */
  private ids = new Map<string, number>();
  /** Host: intents it refused, so a resent one gets the same answer. */
  private readonly refused = new Map<string, RejectReason>();
  private readonly peers = new Map<DeviceId, PeerInfo>();

  private startedAt = 0;
  private probeUntil = 0;
  private lastHostHeard = 0;
  private lastBeat = Number.NEGATIVE_INFINITY;
  private lastHello = Number.NEGATIVE_INFINITY;
  private lastSync = Number.NEGATIVE_INFINITY;
  /** Host clock minus this device's clock (from heartbeats). */
  clockOffset = 0;
  private viewCache: RoomView | null = null;
  /** See `RoomView.quietSeq`. */
  private quietSeq = 0;

  constructor(self: Self, ports: RoomPorts) {
    this.self = self;
    this.ports = ports;
    this.status = 'joining';
  }

  // ---- Derived values ----

  get isHost(): boolean {
    return this.hostId === this.self.id && this.status === 'connected';
  }

  /** This device's seat in the running game, or null. */
  get seat(): SeatId | null {
    return this.meta === null ? null : seatOfDevice(this.meta, this.self.id);
  }

  /** True once a guest has waited too long to be let in. */
  joinTimedOut(now: number): boolean {
    return this.status === 'joining' && now - this.startedAt >= JOIN_TIMEOUT_MS;
  }

  /** The host has gone quiet (or this device is offline): show "Reconnecting". */
  reconnecting(now: number): boolean {
    if (this.status !== 'connected') return false;
    if (!this.online) return true;
    return !this.isHost && now - this.lastHostHeard > HOST_TIMEOUT_MS;
  }

  /** Whether a device was heard from recently (the host counts itself and its own guests). */
  isConnected(id: DeviceId, now: number): boolean {
    if (id === this.self.id) return this.online;
    if (id === this.hostId) return now - this.lastHostHeard <= HOST_TIMEOUT_MS;
    const peer = this.peers.get(id);
    return peer !== undefined && now - peer.lastHeard <= HOST_TIMEOUT_MS;
  }

  /** The host's clock, estimated from heartbeats (turn timers use host time). */
  hostTime(now: number): number {
    return now + (this.isHost ? 0 : this.clockOffset);
  }

  view(): RoomView {
    if (this.viewCache !== null) return this.viewCache;
    let game = this.state;
    for (const { intent } of this.pending) {
      const event = { ...intent, seq: game.seq + 1, turn: game.turn };
      if (checkEvent(game, event) === null) game = applyEvent(game, event);
    }
    this.viewCache = {
      game,
      events: this.events,
      pending: this.pending.map((p) => p.intent),
      quietSeq: this.quietSeq,
    };
    return this.viewCache;
  }

  private requester(id: DeviceId): Requester | null {
    // Only asked once the device is in a room (connected guest, or host).
    const meta = this.meta as RoomMeta;
    const device = deviceOf(meta, id);
    if (device === undefined) return null;
    return { id, role: device.role, seat: seatOfDevice(meta, id), isHost: id === meta.hostId };
  }

  // ---- Output helpers ----

  private changed(): void {
    this.viewCache = null;
    this.ports.emit({ type: 'change' });
  }

  private send<K extends RoomMessage['kind']>(body: Body<K>, to: DeviceId | null = null): void {
    const message = { ...body, v: PROTOCOL_VERSION, from: this.self.id, epoch: this.epoch };
    this.ports.send(message as unknown as RoomMessage, to);
  }

  private notice(notice: Notice): void {
    this.ports.emit({ type: 'notice', notice });
  }

  private setMeta(meta: RoomMeta, broadcast: boolean): void {
    this.meta = meta;
    this.ports.emit({ type: 'meta', meta });
    if (broadcast) this.send<'room'>({ kind: 'room', meta });
    this.changed();
  }

  // ---- Starting ----

  /** Creates a room: listen for an existing host first (`occupied` notice → pick another number). */
  create(now: number): void {
    this.status = 'probing';
    this.startedAt = now;
    this.probeUntil = now + PROBE_MS;
    this.changed();
  }

  /** Joins a room as a guest, optionally with the log stored from an earlier visit. */
  join(now: number, stored: Stored | null = null): void {
    this.status = 'joining';
    this.startedAt = now;
    if (stored !== null) {
      this.restore(stored);
      // Whoever hosts now answers; the stored log only makes catching up quick.
      this.hostId = null;
      this.epoch = 0;
    }
    this.lastHello = Number.NEGATIVE_INFINITY;
    this.sayHello(now, false);
    this.changed();
  }

  /** Resumes as the host of a stored room (after a reload); a newer host will take precedence. */
  resumeHost(now: number, stored: Stored): void {
    this.restore(stored);
    this.status = 'connected';
    this.startedAt = now;
    this.hostId = this.self.id;
    this.lastHostHeard = now;
    this.beat(now);
    this.changed();
  }

  private restore(stored: Stored): void {
    this.meta = stored.meta;
    this.epoch = stored.meta.epoch;
    this.hostId = stored.meta.hostId;
    this.gameId = stored.gameId;
    this.events = [...stored.events];
    this.state = rebuild(this.events);
    this.ids = new Map(this.events.map((e) => [e.id, e.seq]));
    this.quietSeq = this.state.seq;
  }

  private becomeHost(now: number): void {
    const meta = createMeta(this.self);
    this.status = 'connected';
    this.hostId = this.self.id;
    this.epoch = meta.epoch;
    this.lastHostHeard = now;
    this.setMeta(meta, false);
    this.beat(now);
  }

  // ---- Timers ----

  /** Call regularly (every ~250 ms) with the device clock. */
  tick(now: number): void {
    switch (this.status) {
      case 'probing':
        if (now >= this.probeUntil) this.becomeHost(now);
        return;
      case 'joining':
        this.sayHello(now, false);
        return;
      case 'denied':
        return;
      case 'connected':
        break;
    }
    if (!this.online) return;
    if (this.isHost) {
      if (now - this.lastBeat >= HEARTBEAT_MS) this.beat(now);
      return;
    }
    if (now - this.lastBeat >= HEARTBEAT_MS) this.presence(now);
    this.resend(now, false);
    this.maybeElect(now);
  }

  private beat(now: number): void {
    this.lastBeat = now;
    this.send<'heartbeat'>({
      kind: 'heartbeat',
      gameId: this.gameId,
      seq: this.state.seq,
      rev: (this.meta as RoomMeta).rev,
      time: now,
    });
  }

  private presence(now: number): void {
    this.lastBeat = now;
    this.send<'presence'>({
      kind: 'presence',
      role: this.self.role,
      gameId: this.gameId,
      seq: this.state.seq,
      hostOk: now - this.lastHostHeard <= HOST_TIMEOUT_MS,
    });
  }

  private sayHello(now: number, full: boolean): void {
    if (now - this.lastHello < HEARTBEAT_MS && !full) return;
    this.lastHello = now;
    this.lastSync = now;
    const last = this.events.at(-1);
    this.send<'hello'>(
      {
        kind: 'hello',
        name: this.self.name,
        role: this.self.role,
        gameId: this.gameId,
        lastSeq: this.state.seq,
        lastId: last?.id ?? null,
        full,
      },
      this.status === 'connected' ? this.hostId : null,
    );
  }

  /** Asks the host for what this device misses (throttled unless forced). */
  private requestSync(now: number, full = false, force = full): void {
    if (!force && now - this.lastSync < SYNC_THROTTLE_MS) return;
    this.lastHello = Number.NEGATIVE_INFINITY;
    this.sayHello(now, full);
  }

  private resend(now: number, force: boolean): void {
    if (this.gameId === null || this.hostId === null) return;
    for (const p of this.pending) {
      if (!force && now - p.sentAt < RESEND_MS) continue;
      p.sentAt = now;
      this.send<'intent'>({ kind: 'intent', gameId: this.gameId, intent: p.intent }, this.hostId);
    }
  }

  private maybeElect(now: number): void {
    if (this.self.role !== 'player' || this.meta === null) return;
    if (now - this.lastHostHeard <= HOST_TIMEOUT_MS) return;
    const fresh = [...this.peers.entries()].filter(
      ([id, p]) =>
        id !== this.hostId && now - p.lastHeard <= PEER_FRESH_MS && p.epoch === this.epoch,
    );
    // Alone (the whole network dropped) or someone still hears the host: keep waiting.
    if (fresh.length === 0 || fresh.some(([, p]) => p.hostOk)) return;
    const candidates: Candidate[] = [
      { id: this.self.id, seq: this.state.seq },
      ...fresh.filter(([, p]) => p.role === 'player').map(([id, p]) => ({ id, seq: p.seq })),
    ];
    if (electionWinner(candidates) === this.self.id) this.claim(now);
  }

  private claim(now: number): void {
    const meta = this.meta as RoomMeta;
    this.epoch += 1;
    this.hostId = this.self.id;
    this.lastHostHeard = now;
    const next = withHost(meta, this.self.id, this.epoch);
    this.setMeta(next, false);
    this.send<'host/claim'>({
      kind: 'host/claim',
      gameId: this.gameId,
      seq: this.state.seq,
      meta: next,
    });
    this.beat(now);
    // Own intents the old host never confirmed go into the log now.
    const pending = this.pending;
    this.pending = [];
    for (const p of pending) this.ownOrNotice(p.intent, now);
    this.notice({ kind: 'hostChanged', hostId: this.self.id, self: true });
  }

  private ownOrNotice(intent: UnsequencedEvent, now: number): void {
    const result = this.sequenceOwn(intent, now);
    if (typeof result === 'string') {
      this.notice({ kind: 'rejected', id: intent.id, reason: result, type: intent.type });
    }
  }

  // ---- Network and visibility ----

  /** The browser went offline / online. Offline devices keep working locally. */
  setOnline(online: boolean, now: number): void {
    if (online === this.online) return;
    this.online = online;
    if (online) this.wake(now);
    else this.changed();
  }

  /** The page became visible again (a phone woke up): catch up and resend. */
  wake(now: number): void {
    if (this.status === 'connected' && !this.isHost) {
      // A fresh grace period before electing: the connection is coming back.
      this.lastHostHeard = Math.max(this.lastHostHeard, now);
      this.requestSync(now, false, true);
      this.resend(now, true);
    } else if (this.isHost) {
      this.beat(now);
    } else if (this.status === 'joining') {
      this.sayHello(now, true);
    }
    this.changed();
  }

  /**
   * The transport saw a new peer: a host greets it right away (so a creator probing the number
   * hears it). A probe ignores bare peers: they may be guests waiting for this very room.
   */
  peerJoined(now: number): void {
    if (this.status === 'probing') return;
    if (this.isHost) this.beat(now);
    else if (this.status === 'joining') this.sayHello(now, true);
    else this.changed();
  }

  private occupied(): void {
    this.status = 'denied';
    this.notice({ kind: 'occupied' });
    this.changed();
  }

  // ---- Incoming messages ----

  receive(message: RoomMessage, now: number): void {
    if (message.from === this.self.id) return;
    if ('to' in message && message.to !== this.self.id) return;
    if (this.status === 'probing') {
      // Guests still saying hello are waiting for a host: the number is free for us.
      if (message.kind !== 'hello') this.occupied();
      return;
    }
    if (this.status === 'denied') return;
    switch (message.kind) {
      case 'heartbeat':
        this.onHeartbeat(message, now);
        return;
      case 'host/claim':
        this.onClaim(message, now);
        return;
      case 'presence':
        this.onPresence(message, now);
        return;
      case 'private':
        this.ports.emit({
          type: 'private',
          from: message.from,
          channel: message.channel,
          payload: message.payload,
        });
        return;
      default:
        break;
    }
    if (this.isHost) this.receiveAsHost(message, now);
    else this.receiveAsGuest(message, now);
  }

  private notePeer(
    id: DeviceId,
    role: DeviceRole,
    seq: number,
    gameId: string | null,
    epoch: number,
    now: number,
    hostOk: boolean,
  ) {
    this.peers.set(id, { role, seq, gameId, epoch, lastHeard: now, hostOk });
  }

  private onPresence(m: MessageOf<'presence'>, now: number): void {
    this.notePeer(m.from, m.role, m.seq, m.gameId, m.epoch, now, m.hostOk);
    // A guest that missed a handover learns the current host from its heartbeat.
    if (this.isHost && m.epoch < this.epoch) this.beat(now);
    this.changed();
  }

  /** Another device claims to host at `epoch`: follow it if its claim beats the current one. */
  private follow(from: DeviceId, epoch: number, now: number): boolean {
    const current = { id: this.hostId ?? from, epoch: this.epoch };
    if (from !== this.hostId && this.hostId !== null && !claimBeats({ id: from, epoch }, current)) {
      // A stale or losing host: tell it who hosts (it will follow).
      if (this.isHost) this.beat(now);
      return false;
    }
    if (epoch < this.epoch) return false;
    const changedHost = from !== this.hostId;
    const gap = now - this.lastHostHeard > HEARTBEAT_MS * 1.5;
    this.epoch = epoch;
    this.hostId = from;
    this.lastHostHeard = now;
    if (this.status !== 'connected') return true;
    if (changedHost) this.notice({ kind: 'hostChanged', hostId: from, self: false });
    if (changedHost || gap) {
      // A new host, or the host is back after a silence: catch up and resend.
      this.requestSync(now);
      this.resend(now, true);
    }
    return true;
  }

  private onHeartbeat(m: MessageOf<'heartbeat'>, now: number): void {
    if (!this.follow(m.from, m.epoch, now)) return;
    this.clockOffset = m.time - now;
    if (this.status === 'joining') {
      this.sayHello(now, false);
      return;
    }
    // Behind (missed events or a new game), ahead (a new host misses events this device has, so
    // it will fetch them) or an older room meta: ask the host.
    const differs = m.gameId !== this.gameId || m.seq !== this.state.seq;
    if (differs || (this.meta !== null && m.rev > this.meta.rev)) this.requestSync(now);
    this.changed();
  }

  private onClaim(m: MessageOf<'host/claim'>, now: number): void {
    if (!this.follow(m.from, m.epoch, now)) return;
    if (this.meta === null || m.meta.rev >= this.meta.rev || m.meta.epoch > this.meta.epoch) {
      this.setMeta(m.meta, false);
    }
    this.changed();
  }

  // ---- Host ----

  private receiveAsHost(m: RoomMessage, now: number): void {
    switch (m.kind) {
      case 'hello':
        this.onHello(m, now);
        return;
      case 'intent':
        this.onIntent(m, now);
        return;
      case 'lobby':
        this.onLobby(m);
        return;
      case 'push':
        this.onPush(m, now);
        return;
      default:
        // room / event / snapshot / reject / denied / pull are for guests.
        return;
    }
  }

  private onHello(m: MessageOf<'hello'>, now: number): void {
    const meta = this.meta as RoomMeta;
    this.notePeer(m.from, m.role, m.lastSeq, m.gameId, this.epoch, now, true);
    if (meta.kicked.includes(m.from)) {
      this.send<'denied'>({ kind: 'denied', to: m.from, reason: 'kicked' }, m.from);
      return;
    }
    if (deviceOf(meta, m.from) === undefined && meta.locked) {
      this.send<'denied'>({ kind: 'denied', to: m.from, reason: 'locked' }, m.from);
      return;
    }
    const next = upsertDevice(meta, { id: m.from, name: m.name, role: m.role });
    if (next !== meta) this.setMeta(next, true);
    const snapshot = (full: boolean, events: readonly GameEvent[]) =>
      this.send<'snapshot'>(
        { kind: 'snapshot', to: m.from, meta: this.meta as RoomMeta, full, events },
        m.from,
      );
    if (this.gameId === null || m.full || m.gameId !== this.gameId) {
      snapshot(true, this.events);
      return;
    }
    if (m.lastSeq <= this.state.seq) {
      const match = m.lastSeq === 0 || this.events[m.lastSeq - 1]?.id === m.lastId;
      snapshot(!match, match ? this.events.slice(m.lastSeq) : this.events);
      return;
    }
    // The guest has more than the host (it heard the old host longer): fetch the rest.
    snapshot(false, []);
    this.send<'pull'>(
      {
        kind: 'pull',
        to: m.from,
        gameId: this.gameId,
        after: this.state.seq,
        afterId: (this.events.at(-1) as GameEvent).id,
      },
      m.from,
    );
  }

  /** Sends a log event with the id of the one before it. */
  private sendEvent(event: GameEvent, to: DeviceId | null = null): void {
    const prev = this.events[event.seq - 2]?.id ?? null;
    this.send<'event'>({ kind: 'event', gameId: this.gameId as string, event, prev }, to);
  }

  private onPush(m: MessageOf<'push'>, now: number): void {
    if (m.gameId !== this.gameId) return;
    const added: GameEvent[] = [];
    for (const event of m.events) {
      if (event.seq !== this.state.seq + 1 || checkEvent(this.state, event) !== null) break;
      this.append(event);
      added.push(event);
    }
    if (added.length === 0) return;
    this.quietSeq = this.state.seq;
    this.ports.emit({ type: 'log', mode: 'append', gameId: this.gameId, events: added });
    for (const event of added) this.sendEvent(event);
    this.lastBeat = now - HEARTBEAT_MS;
    this.changed();
  }

  private reject(to: DeviceId, id: string, reason: RejectReason): void {
    this.send<'reject'>({ kind: 'reject', to, id, reason }, to);
  }

  private onIntent(m: MessageOf<'intent'>, now: number): void {
    if (m.epoch < this.epoch) {
      // Sent to an older host: tell the sender who hosts now; it will resend.
      this.beat(now);
      return;
    }
    const id = m.intent.id;
    const known = this.ids.get(id);
    if (known !== undefined) {
      this.sendEvent(this.events[known - 1] as GameEvent, m.from);
      return;
    }
    const refused = this.refused.get(id);
    if (refused !== undefined) {
      this.reject(m.from, id, refused);
      return;
    }
    if (m.gameId !== this.gameId) {
      this.reject(m.from, id, 'notReady');
      return;
    }
    const requester = this.requester(m.from);
    const result = requester === null ? 'permission' : this.sequence(m.intent, requester, now);
    if (typeof result === 'string') {
      this.refused.set(id, result);
      this.reject(m.from, id, result);
    }
  }

  /** Puts an intent in the log. Returns the event, or why it was refused. */
  private sequence(
    intent: UnsequencedEvent,
    requester: Requester,
    now: number,
  ): GameEvent | RejectReason {
    const { byHost: _ignored, ...clean } = intent;
    const base = { ...clean, seq: this.state.seq + 1, turn: this.state.turn, at: now } as GameEvent;
    const permission = checkPermission(this.state, base, requester, (this.meta as RoomMeta).mode);
    if (!permission.allowed) return 'permission';
    const event: GameEvent = permission.byHost ? { ...base, byHost: true } : base;
    const reason: RejectionCode | null = checkEvent(this.state, event);
    if (reason !== null) return reason;
    this.append(event);
    this.ports.emit({ type: 'log', mode: 'append', gameId: this.gameId, events: [event] });
    this.sendEvent(event);
    this.changed();
    return event;
  }

  private sequenceOwn(intent: UnsequencedEvent, now: number): GameEvent | RejectReason {
    // The host is always in its own room.
    return this.sequence(intent, this.requester(this.self.id) as Requester, now);
  }

  private append(event: GameEvent): void {
    this.state = applyEvent(this.state, event);
    // A new array: the UI compares logs by reference.
    this.events = [...this.events, event];
    this.ids.set(event.id, event.seq);
  }

  private onLobby(m: MessageOf<'lobby'>): void {
    const result = applyLobbyOp(this.meta as RoomMeta, m.from, m.request);
    if (result.ok) {
      if (result.meta !== this.meta) this.setMeta(result.meta, true);
    } else {
      this.reject(m.from, m.id, result.reason);
    }
  }

  // ---- Guest ----

  private receiveAsGuest(m: RoomMessage, now: number): void {
    const fromHost = m.from === this.hostId || this.hostId === null;
    if (!fromHost && m.kind !== 'snapshot') return;
    switch (m.kind) {
      case 'snapshot':
        this.onSnapshot(m, now);
        return;
      case 'room':
        this.onRoom(m.meta, now);
        return;
      case 'event':
        this.onEvent(m, now);
        return;
      case 'reject':
        this.onReject(m);
        return;
      case 'denied':
        this.status = 'denied';
        this.deniedReason = m.reason;
        this.notice({ kind: 'denied', reason: m.reason });
        this.changed();
        return;
      case 'pull':
        this.onPull(m, now);
        return;
      default:
        return;
    }
  }

  /** A new game id (a game started, or the room went back to the lobby): start an empty log. */
  private switchGame(gameId: string | null): void {
    if (gameId === this.gameId) return;
    this.gameId = gameId;
    this.events = [];
    this.state = initialState();
    this.ids = new Map();
    this.buffer.clear();
    this.pending = [];
    this.quietSeq = 0;
    this.ports.emit({ type: 'log', mode: 'replace', gameId, events: [] });
  }

  private onSnapshot(m: MessageOf<'snapshot'>, now: number): void {
    if (m.epoch < this.epoch) return;
    if (m.from !== this.hostId && !this.follow(m.from, m.epoch, now)) return;
    this.hostId = m.from;
    this.epoch = m.epoch;
    this.lastHostHeard = now;
    this.status = 'connected';
    this.setMeta(m.meta, false);
    if (m.full) this.replaceLog(m.meta.gameId, m.events);
    else {
      this.switchGame(m.meta.gameId);
      // Quiet before applying: applying reports the change, and the store reads the view then.
      this.quietSeq = Math.max(this.state.seq, ...m.events.map((e) => e.seq));
      this.applyEvents(
        m.events.map((event) => ({ event })),
        now,
      );
    }
    this.resend(now, true);
    this.changed();
  }

  /** Takes over the host's log; own events it does not have are submitted again. */
  private replaceLog(gameId: string | null, events: readonly GameEvent[]): void {
    const keep = new Set(events.map((e) => e.id));
    const lost = this.events.filter((e) => this.authored.has(e.id) && !keep.has(e.id));
    const same =
      gameId === this.gameId &&
      events.length === this.events.length &&
      events.every((e, i) => e.id === this.events[i]?.id);
    if (same) return;
    this.gameId = gameId;
    let state = initialState();
    const valid: GameEvent[] = [];
    for (const event of events) {
      if (checkEvent(state, event) !== null) break;
      state = applyEvent(state, event);
      valid.push(event);
    }
    this.events = valid;
    this.state = state;
    this.ids = new Map(valid.map((e) => [e.id, e.seq]));
    this.quietSeq = state.seq;
    this.buffer.clear();
    const pendingIds = new Set(this.pending.map((p) => p.intent.id));
    this.pending = [
      ...lost
        .filter((e) => !pendingIds.has(e.id))
        .map((e) => ({ intent: stripSeq(e), sentAt: Number.NEGATIVE_INFINITY })),
      ...this.pending.filter((p) => !keep.has(p.intent.id)),
    ];
    this.ports.emit({ type: 'log', mode: 'replace', gameId, events: valid });
  }

  private onRoom(meta: RoomMeta, now: number): void {
    if (this.meta !== null && meta.rev <= this.meta.rev && meta.epoch === this.meta.epoch) return;
    this.setMeta(meta, false);
    if (meta.gameId !== this.gameId) {
      this.switchGame(meta.gameId);
      this.requestSync(now);
    }
    if (deviceOf(meta, this.self.id) === undefined && meta.kicked.includes(this.self.id)) {
      this.status = 'denied';
      this.deniedReason = 'kicked';
      this.notice({ kind: 'denied', reason: 'kicked' });
    }
    this.changed();
  }

  private onEvent(m: MessageOf<'event'>, now: number): void {
    if (m.gameId !== this.gameId) {
      if (this.meta?.gameId === m.gameId || m.event.seq === 1) this.switchGame(m.gameId);
      else {
        this.requestSync(now);
        return;
      }
    }
    this.applyEvents([{ event: m.event, prev: m.prev }], now);
  }

  /** Applies host events in order; buffers ones after a gap and asks for the missing ones. */
  private applyEvents(
    incoming: readonly { event: GameEvent; prev?: string | null }[],
    now: number,
  ): void {
    const added: GameEvent[] = [];
    for (const item of incoming) {
      const { event } = item;
      if (event.seq <= this.state.seq) {
        if (this.events[event.seq - 1]?.id !== event.id) this.requestSync(now, true);
        continue;
      }
      this.buffer.set(event.seq, item);
    }
    for (let next = this.buffer.get(this.state.seq + 1); next !== undefined;) {
      this.buffer.delete(next.event.seq);
      const last = this.events.at(-1)?.id ?? null;
      const broken = next.prev !== undefined && next.prev !== last;
      if (broken || checkEvent(this.state, next.event) !== null) {
        // The logs disagree (a handover in between): take the host's whole log.
        this.buffer.clear();
        this.requestSync(now, true);
        break;
      }
      this.append(next.event);
      added.push(next.event);
      next = this.buffer.get(this.state.seq + 1);
    }
    if (this.buffer.size > 0) this.requestSync(now);
    if (added.length === 0) return;
    const confirmed = new Set(added.map((e) => e.id));
    this.pending = this.pending.filter((p) => !confirmed.has(p.intent.id));
    this.ports.emit({ type: 'log', mode: 'append', gameId: this.gameId, events: added });
    this.changed();
  }

  private onReject(m: MessageOf<'reject'>): void {
    const pending = this.pending.find((p) => p.intent.id === m.id);
    if (pending !== undefined) {
      this.pending = this.pending.filter((p) => p !== pending);
      this.notice({ kind: 'rejected', id: m.id, reason: m.reason, type: pending.intent.type });
      this.changed();
      return;
    }
    if (m.reason === 'seatTaken' || m.reason === 'seat' || m.reason === 'permission') {
      this.notice({ kind: 'lobbyRejected', reason: m.reason });
    }
  }

  private onPull(m: MessageOf<'pull'>, now: number): void {
    if (m.gameId !== this.gameId) return;
    const at = this.events[m.after - 1];
    if (m.after > 0 && at?.id !== m.afterId) {
      // Our logs split before that point: take the host's log (own changes are sent again).
      this.requestSync(now, true);
      return;
    }
    this.send<'push'>(
      { kind: 'push', gameId: m.gameId, events: this.events.slice(m.after) },
      m.from,
    );
  }

  // ---- Local actions ----

  /**
   * Submits changes made on this device (all or nothing). The host puts them in the log at once;
   * a guest shows them as pending and sends them as intents. False when they are not allowed now.
   */
  submit(drafts: readonly EventDraft[], now: number): boolean {
    return this.submitIds(drafts, now) !== null;
  }

  /** Like `submit`, returning the ids of the new events (for undo toasts), or null. */
  submitIds(drafts: readonly EventDraft[], now: number): string[] | null {
    if (this.status !== 'connected' || this.gameId === null || drafts.length === 0) return null;
    const requester = this.requester(this.self.id);
    const actor = requester === null ? null : actorFor(requester);
    if (requester === null || actor === null) return null;
    // Check the whole batch against what this device shows.
    let game = this.view().game;
    const intents: UnsequencedEvent[] = [];
    const mode = (this.meta as RoomMeta).mode;
    for (const draft of drafts) {
      const stamp = { id: this.ports.newId(), at: now };
      const intent = prepareEvent({ ...draft, actor }, stamp, game.turn);
      const event = { ...intent, seq: game.seq + 1 };
      if (!checkPermission(game, event, requester, mode).allowed) return null;
      if (checkEvent(game, event) !== null) return null;
      game = applyEvent(game, event);
      intents.push(intent);
    }
    for (const intent of intents) {
      this.authored.add(intent.id);
      if (this.isHost) {
        this.sequenceOwn(intent, now);
      } else {
        this.pending.push({ intent, sentAt: now });
        this.send<'intent'>({ kind: 'intent', gameId: this.gameId, intent }, this.hostId);
      }
    }
    this.changed();
    return intents.map((i) => i.id);
  }

  /** A lobby request of this device (the host applies it directly). */
  request(op: LobbyOp): void {
    if (this.meta === null || this.status !== 'connected') return;
    if (this.isHost) {
      const result = applyLobbyOp(this.meta, this.self.id, op);
      if (result.ok) {
        if (result.meta !== this.meta) this.setMeta(result.meta, true);
      } else {
        this.notice({ kind: 'lobbyRejected', reason: result.reason });
      }
      return;
    }
    this.send<'lobby'>({ kind: 'lobby', id: this.ports.newId(), request: op }, this.hostId);
  }

  /** Host-only changes to the room. */
  private hostEdit(edit: (meta: RoomMeta) => RoomMeta): boolean {
    if (!this.isHost || this.meta === null) return false;
    const next = edit(this.meta);
    if (next !== this.meta) this.setMeta(next, true);
    return true;
  }

  setSeatCount(count: number): boolean {
    return this.hostEdit((m) => setSeatCount(m, count));
  }

  moveSeat(key: string, to: number): boolean {
    return this.hostEdit((m) => moveLobbySeat(m, key, to));
  }

  setStartingLife(life: number): boolean {
    return this.hostEdit((m) => setStartingLife(m, life));
  }

  setLocked(locked: boolean): boolean {
    return this.hostEdit((m) => setLocked(m, locked));
  }

  setMode(mode: PermissionMode): boolean {
    return this.hostEdit((m) => setMode(m, mode));
  }

  setFirst(first: SeatId | null): boolean {
    return this.hostEdit((m) => setFirst(m, first));
  }

  /** Host: a fair random first player. */
  pickFirst(): SeatId | null {
    const meta = this.meta;
    if (!this.isHost || meta?.gameId !== null) return null;
    const first = pickFirst(meta.seats.length, this.ports.random);
    this.setFirst(first);
    return first;
  }

  kick(id: DeviceId): boolean {
    if (!this.isHost || id === this.self.id) return false;
    this.hostEdit((m) => kickDevice(m, id));
    this.send<'denied'>({ kind: 'denied', to: id, reason: 'kicked' }, id);
    this.peers.delete(id);
    return true;
  }

  /** Host: starts the game for the lobby as it is. */
  startGame(now: number): boolean {
    const meta = this.meta;
    if (!this.isHost || meta?.gameId !== null) return false;
    let state = initialState();
    const events: GameEvent[] = [];
    for (const draft of startDrafts(meta)) {
      const intent = prepareEvent(draft, { id: this.ports.newId(), at: now }, state.turn);
      const event = { ...intent, seq: state.seq + 1 };
      state = applyEvent(state, event);
      events.push(event);
    }
    const gameId = state.gameId as string;
    this.gameId = gameId;
    this.events = events;
    this.state = state;
    this.ids = new Map(events.map((e) => [e.id, e.seq]));
    this.refused.clear();
    this.ports.emit({ type: 'log', mode: 'replace', gameId, events });
    this.setMeta(setGame(meta, gameId), true);
    for (const event of events) this.sendEvent(event);
    this.changed();
    return true;
  }

  /** Host: back to the lobby for another game with the same people. */
  backToLobby(): boolean {
    if (!this.isHost || this.meta?.gameId == null) return false;
    this.switchGame(null);
    return this.hostEdit((m) => setGame(m, null));
  }

  /** Sends hidden information to one device only. */
  sendPrivate(to: DeviceId, channel: string, payload: JsonValue): void {
    this.send<'private'>({ kind: 'private', to, channel, payload }, to);
  }
}
