/**
 * The room store: the room session on this device (src/net/session.ts) as React state. One room
 * at a time; opening another room (or leaving) closes the session.
 */
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import type { EventDraft, UnsequencedEvent } from '../core/game/log';
import { initialState, type GameState } from '../core/game/state';
import type { GameEvent, SeatId } from '../core/game/types';
import { logHash } from '../core/room/hash';
import type { JsonValue, LobbyOp } from '../core/room/messages';
import type { NodeStatus, Notice } from '../core/room/node';
import type { RoomStorage } from '../core/room/storage';
import type { DeviceId, DeviceRole, PermissionMode, RoomMeta } from '../core/room/types';
import { RoomSession, type SessionEnv, type SessionPhase } from '../net/session';
import type { TransportFactory } from '../net/transport';

export type RoomNotice = { id: number; notice: Notice };

export type RoomState = {
  /** The session's room number (while creating: the number being tried). */
  room: string | null;
  /** 'idle' = no room open on this device. */
  phase: SessionPhase | 'idle';
  status: NodeStatus;
  deniedReason: 'locked' | 'kicked' | null;
  role: DeviceRole;
  deviceId: DeviceId;
  meta: RoomMeta | null;
  isHost: boolean;
  seat: SeatId | null;
  /** What this device shows: the confirmed log plus its own pending changes. */
  game: GameState;
  /** The confirmed log. */
  events: readonly GameEvent[];
  pending: readonly UnsequencedEvent[];
  /** Events up to this seq came in all at once (reload, catch-up): they never animate. */
  quietSeq: number;
  hash: string;
  reconnecting: boolean;
  joinTimedOut: boolean;
  online: boolean;
  /** Host clock minus this device's clock. */
  clockOffset: number;
  connected: ReadonlySet<DeviceId>;
  notices: readonly RoomNotice[];

  /** Opens a room (null = create one) as a player or display. Keeps a session already open on it. */
  open: (room: string | null, role: DeviceRole, name: string) => void;
  close: () => void;
  /** Submits changes; returns the new events' ids, or null when they are not allowed. */
  submit: (drafts: readonly EventDraft[]) => string[] | null;
  request: (op: LobbyOp) => void;
  dismissNotice: (id: number) => void;
  setSeatCount: (count: number) => void;
  moveSeat: (key: string, to: number) => void;
  setStartingLife: (life: number) => void;
  setLocked: (locked: boolean) => void;
  setMode: (mode: PermissionMode) => void;
  setFirst: (first: SeatId | null) => void;
  pickFirst: () => void;
  kick: (id: DeviceId) => void;
  startGame: () => void;
  backToLobby: () => void;
  sendPrivate: (to: DeviceId, channel: string, payload: JsonValue) => void;
};

export type RoomStoreDeps = {
  transport: TransportFactory;
  storage: RoomStorage;
  env: SessionEnv;
  deviceId: () => DeviceId;
  forcedNumber?: () => string | null;
};

const EMPTY_GAME = initialState();

export function createRoomStore(deps: RoomStoreDeps): UseBoundStore<StoreApi<RoomState>> {
  return create<RoomState>()((set, get) => {
    let session: RoomSession | null = null;
    let stops: (() => void)[] = [];
    let noticeId = 0;

    const sync = () => {
      const s = session;
      if (s === null) return;
      const node = s.node;
      const view = node.view();
      const now = s.now();
      set({
        room: s.room,
        phase: s.phase,
        status: node.status,
        deniedReason: node.deniedReason,
        meta: node.meta,
        isHost: node.isHost,
        seat: node.seat,
        game: view.game,
        events: view.events,
        pending: view.pending,
        quietSeq: view.quietSeq,
        hash: logHash(view.events),
        reconnecting: node.reconnecting(now),
        joinTimedOut: node.joinTimedOut(now),
        online: node.online,
        clockOffset: node.clockOffset,
        connected: s.connectedDevices(),
      });
    };

    const close = () => {
      for (const stop of stops) stop();
      stops = [];
      session?.close();
      session = null;
      set({
        room: null,
        phase: 'idle',
        status: 'joining',
        deniedReason: null,
        meta: null,
        isHost: false,
        seat: null,
        game: EMPTY_GAME,
        events: [],
        pending: [],
        quietSeq: 0,
        hash: logHash([]),
        reconnecting: false,
        joinTimedOut: false,
        notices: [],
      });
    };

    /** Runs an action on the open session (no-op without one). */
    const on = <T>(fn: (s: RoomSession) => T): T | undefined => {
      if (session === null) return undefined;
      const result = fn(session);
      sync();
      return result;
    };

    return {
      room: null,
      phase: 'idle',
      status: 'joining',
      deniedReason: null,
      role: 'player',
      deviceId: '',
      meta: null,
      isHost: false,
      seat: null,
      game: EMPTY_GAME,
      events: [],
      pending: [],
      quietSeq: 0,
      hash: logHash([]),
      reconnecting: false,
      joinTimedOut: false,
      online: true,
      clockOffset: 0,
      connected: new Set(),
      notices: [],

      open: (room, role, name) => {
        if (session !== null && room !== null && session.room === room && get().role === role) {
          if (session.phase !== 'closed' && session.phase !== 'failed') return;
        }
        close();
        const deviceId = deps.deviceId();
        const s = new RoomSession({
          room,
          self: { id: deviceId, name, role },
          transport: deps.transport,
          storage: deps.storage,
          env: deps.env,
          ...(deps.forcedNumber === undefined ? {} : { forcedNumber: deps.forcedNumber }),
        });
        session = s;
        stops = [
          s.subscribe(sync),
          s.onNotice((notice) =>
            set((state) => ({ notices: [...state.notices, { id: ++noticeId, notice }] })),
          ),
        ];
        set({ role, deviceId });
        sync();
        void s.start().then(sync);
      },

      close,

      submit: (drafts) => on((s) => s.submitIds(drafts)) ?? null,
      request: (op) => on((s) => s.request(op)),
      dismissNotice: (id) => set((s) => ({ notices: s.notices.filter((n) => n.id !== id) })),
      setSeatCount: (count) => on((s) => s.setSeatCount(count)),
      moveSeat: (key, to) => on((s) => s.moveSeat(key, to)),
      setStartingLife: (life) => on((s) => s.setStartingLife(life)),
      setLocked: (locked) => on((s) => s.setLocked(locked)),
      setMode: (mode) => on((s) => s.setMode(mode)),
      setFirst: (first) => on((s) => s.setFirst(first)),
      pickFirst: () => on((s) => s.pickFirst()),
      kick: (id) => on((s) => s.kick(id)),
      startGame: () => on((s) => s.startGame()),
      backToLobby: () => on((s) => s.backToLobby()),
      sendPrivate: (to, channel, payload) => on((s) => s.sendPrivate(to, channel, payload)),
    };
  });
}
