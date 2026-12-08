/**
 * The real transport: Trystero (WebRTC data channels) with signalling over Nostr relays.
 *
 * Room `cmdr-<number>` under the app id `mtg-score`; the room number is the password, which
 * encrypts the connection offers that pass through the public relays. Relays come from the
 * Settings override (`mtgscore.relays`, also how e2e tests point at a local relay), otherwise
 * Trystero's defaults. Public STUN only (Trystero's defaults); no TURN at launch.
 *
 * Trystero is loaded on first use, so it stays out of the main bundle.
 */
import { Listeners, type PeerId, type Transport } from './transport';

export const APP_ID = 'mtg-score';

/** The Trystero room id for a room number. */
export function trysteroRoomId(room: string): string {
  return `cmdr-${room}`;
}

type TrysteroRoom = {
  leave: () => Promise<void>;
  getPeers: () => Record<string, unknown>;
  send: (data: unknown, to?: PeerId) => void;
};

/** The `joinRoom` config for a room (exported for tests). */
export function roomConfig(room: string, relays: readonly string[]) {
  return {
    appId: APP_ID,
    password: room,
    identity: 'none' as const,
    relayConfig:
      relays.length > 0
        ? { urls: [...relays], warnOnRelayFailure: false }
        : { warnOnRelayFailure: false },
  };
}

export function createTrysteroTransport(room: string, relays: readonly string[]): Transport {
  const message = new Listeners<[unknown, PeerId]>();
  const join = new Listeners<[PeerId]>();
  const leave = new Listeners<[PeerId]>();
  let current: TrysteroRoom | null = null;
  /** Increases with every join/leave, so a slow import can't join a room that was left. */
  let generation = 0;

  const open = async (mine: number) => {
    const { joinRoom } = await import('trystero');
    if (mine !== generation) return;
    const trystero = joinRoom(roomConfig(room, relays), trysteroRoomId(room));
    const action = trystero.makeAction('m');
    action.onMessage((data, context) => message.emit(data, context.peerId));
    trystero.onPeerJoin(({ peerId }) => join.emit(peerId));
    trystero.onPeerLeave(({ peerId }) => leave.emit(peerId));
    current = {
      leave: () => trystero.leave(),
      getPeers: () => trystero.getPeers(),
      send: (data, to) => {
        void action.send(data as never, to === undefined ? undefined : { target: to }).catch(() => {
          // A peer that just left: the protocol resends what matters.
        });
      },
    };
  };

  return {
    join: () => {
      if (current !== null) return;
      const mine = ++generation;
      void open(mine);
    },
    leave: () => {
      generation++;
      const left = current;
      current = null;
      void left?.leave().catch(() => undefined);
    },
    send: (data, to) => current?.send(data, to),
    onMessage: (handler) => message.add(handler),
    onPeerJoin: (handler) => join.add(handler),
    onPeerLeave: (handler) => leave.add(handler),
    peers: () => Object.keys(current?.getPeers() ?? {}),
  };
}
