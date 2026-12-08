import { afterEach, describe, expect, it, vi } from 'vitest';

type Handler = (...args: unknown[]) => void;
const rooms: {
  config: Record<string, unknown>;
  id: string;
  handlers: Record<string, Handler>;
  sent: unknown[][];
  left: boolean;
}[] = [];

vi.mock('trystero', () => ({
  joinRoom: (config: Record<string, unknown>, id: string) => {
    const room = {
      config,
      id,
      handlers: {} as Record<string, Handler>,
      sent: [] as unknown[][],
      left: false,
    };
    rooms.push(room);
    return {
      makeAction: () => ({
        onMessage: (h: Handler) => (room.handlers.message = h),
        send: (data: unknown, options?: unknown) => {
          room.sent.push([data, options]);
          return data === 'fail' ? Promise.reject(new Error('gone')) : Promise.resolve();
        },
      }),
      onPeerJoin: (h: Handler) => (room.handlers.join = h),
      onPeerLeave: (h: Handler) => (room.handlers.leave = h),
      getPeers: () => ({ p1: {}, p2: {} }),
      leave: () => {
        room.left = true;
        return Promise.resolve();
      },
    };
  },
}));

const { createTrysteroTransport, roomConfig, trysteroRoomId, APP_ID } = await import('./trystero');

async function settle() {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
}

afterEach(() => {
  rooms.length = 0;
});

describe('Trystero transport', () => {
  it('uses the app id, cmdr-<number> and the number as password; relays from the override', () => {
    expect(trysteroRoomId('123456')).toBe('cmdr-123456');
    expect(roomConfig('123456', [])).toEqual({
      appId: APP_ID,
      password: '123456',
      identity: 'none',
      relayConfig: { warnOnRelayFailure: false },
    });
    expect(roomConfig('1', ['ws://localhost:4174']).relayConfig).toEqual({
      urls: ['ws://localhost:4174'],
      warnOnRelayFailure: false,
    });
  });

  it('joins lazily, relays messages and peers, sends to one or all, and leaves', async () => {
    const t = createTrysteroTransport('654321', ['ws://r']);
    const got: unknown[] = [];
    t.onMessage((data, from) => got.push(['msg', data, from]));
    t.onPeerJoin((p) => got.push(['join', p]));
    t.onPeerLeave((p) => got.push(['leave', p]));
    expect(t.peers()).toEqual([]);
    t.send('early');
    t.join();
    t.join();
    await settle();
    expect(rooms).toHaveLength(1);
    expect(rooms[0]?.id).toBe('cmdr-654321');
    const room = rooms[0]!;
    room.handlers.message?.({ hi: 1 }, { peerId: 'p1' });
    room.handlers.join?.({ peerId: 'p2' });
    room.handlers.leave?.({ peerId: 'p2' });
    expect(got).toEqual([
      ['msg', { hi: 1 }, 'p1'],
      ['join', 'p2'],
      ['leave', 'p2'],
    ]);
    t.send({ a: 1 });
    t.send({ b: 2 }, 'p1');
    t.send('fail');
    await settle();
    expect(room.sent).toEqual([
      [{ a: 1 }, undefined],
      [{ b: 2 }, { target: 'p1' }],
      ['fail', undefined],
    ]);
    expect(t.peers()).toEqual(['p1', 'p2']);
    t.leave();
    expect(room.left).toBe(true);
    expect(t.peers()).toEqual([]);
    t.leave();
  });

  it('a leave before the library loaded cancels the join', async () => {
    const t = createTrysteroTransport('1', []);
    t.join();
    t.leave();
    await settle();
    expect(rooms).toHaveLength(0);
  });
});
