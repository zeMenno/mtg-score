/**
 * Sync properties (docs/SPEC.md → Testing → Sync): random intents from 4–6 devices with dropped,
 * duplicated, delayed and reordered messages, devices dropping off and coming back, offline
 * phases and a host that dies mid-game. Once the network heals, every surviving device has the
 * same log (same hash), no event appears twice, and every change a surviving device made is either
 * in the log or was explicitly refused.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { commanderDamageDraft, counterDraft, passTurnDraft } from '../game/drafts';
import type { EventDraft } from '../game/log';
import { TABLE_ACTOR } from '../game/types';
import { HOST_TIMEOUT_MS } from './election';
import { logHash } from './hash';
import { involvedSeats } from './permissions';
import type { RoomNode } from './node';
import { TestNet, type Faults } from './testnet';

const T = TABLE_ACTOR;

type Step =
  | { kind: 'act'; who: number; op: number; x: number; y: number }
  | { kind: 'wait'; ms: number }
  | { kind: 'blip'; who: number; ms: number; offline: boolean }
  | { kind: 'cut'; a: number; b: number; ms: number }
  | { kind: 'killHost' };

const stepArb: fc.Arbitrary<Step> = fc.oneof(
  {
    weight: 10,
    arbitrary: fc.record({
      kind: fc.constant('act' as const),
      who: fc.nat(),
      op: fc.nat(),
      x: fc.nat(),
      y: fc.integer({ min: 1, max: 9 }),
    }),
  },
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant('wait' as const),
      ms: fc.integer({ min: 50, max: 2500 }),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant('blip' as const),
      who: fc.nat(),
      ms: fc.integer({ min: 200, max: 9000 }),
      offline: fc.boolean(),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant('cut' as const),
      a: fc.nat(),
      b: fc.nat(),
      ms: fc.integer({ min: 200, max: 9000 }),
    }),
  },
  { weight: 1, arbitrary: fc.constant({ kind: 'killHost' as const }) },
);

const faultsArb: fc.Arbitrary<Faults> = fc.record({
  drop: fc.constantFrom(0, 0.05, 0.2, 0.35),
  duplicate: fc.constantFrom(0, 0.1, 0.3),
  maxDelay: fc.constantFrom(0, 120, 600),
});

export const scenarioArb = fc.record({
  seed: fc.nat(),
  guests: fc.integer({ min: 3, max: 5 }),
  display: fc.boolean(),
  faults: faultsArb,
  steps: fc.array(stepArb, { minLength: 10, maxLength: 45 }),
});

/** A draft this device would plausibly make (it may still be refused). */
function draftFor(node: RoomNode, op: number, x: number, y: number): EventDraft | null {
  const game = node.view().game;
  if (game.phase !== 'playing') return null;
  const seats = game.seats.length;
  const own = node.seat;
  const other = (x % seats) + 1;
  const seat = own ?? other;
  switch (op % 6) {
    case 0:
      return { type: 'life/changed', actor: T, payload: { seat, delta: x % 2 === 0 ? -y : y } };
    case 1:
      return other === seat ? null : commanderDamageDraft(other, seat, 0, y, T);
    case 2:
      return counterDraft(seat, 'poison', 1, T);
    case 3:
      return passTurnDraft(game, T, x % 7 === 0);
    case 4: {
      // Undo the newest change involving this seat (or anything, for the host).
      const events = [...node.events].reverse();
      const target = events.find(
        (e) =>
          e.type !== 'event/reverted' &&
          game.entries[e.id]?.blockers === 0 &&
          (own === null || involvedSeats(e).includes(own)),
      );
      return target === undefined
        ? null
        : { type: 'event/reverted', actor: T, payload: { eventId: target.id } };
    }
    default:
      // The host fixing someone else's life.
      return { type: 'life/changed', actor: T, payload: { seat: other, delta: -1 } };
  }
}

type Scenario = typeof scenarioArb extends fc.Arbitrary<infer S> ? S : never;

export function run(scenario: Scenario) {
  const { seed, guests, display, faults, steps } = scenario;
  const net = new TestNet(seed);
  const ids = Array.from({ length: guests }, (_, i) => `g${i + 1}`);
  net.room('h', [
    ...ids.map((id) => ({ id })),
    ...(display ? [{ id: 'tv', role: 'display' as const }] : []),
  ]);
  net.node('h').setSeatCount(guests + 1);
  ids.forEach((id, i) => net.node(id).request({ op: 'claim', seat: `s${i + 2}` }));
  net.run(500);
  expect(net.node('h').startGame(net.now)).toBe(true);
  net.run(500);

  /** Ids of changes each device submitted (accepted locally). */
  const submitted = new Map<string, Set<string>>();
  const all = ['h', ...ids, ...(display ? ['tv'] : [])];
  const restore: { at: number; undo: () => void }[] = [];
  let killed: string | null = null;

  net.faults = faults;
  for (const step of steps) {
    const alive = all.filter((id) => net.nodes.has(id));
    switch (step.kind) {
      case 'act': {
        const node = net.node(alive[step.who % alive.length] as string);
        const draft = draftFor(node, step.op, step.x, step.y);
        if (draft === null) break;
        const before = new Set([
          ...node.view().pending.map((p) => p.id),
          ...node.events.map((e) => e.id),
        ]);
        if (node.submit([draft], net.now)) {
          const mine = submitted.get(node.self.id) ?? new Set<string>();
          for (const id of [
            ...node.view().pending.map((p) => p.id),
            ...node.events.map((e) => e.id),
          ]) {
            if (!before.has(id)) mine.add(id);
          }
          submitted.set(node.self.id, mine);
        }
        net.flush();
        break;
      }
      case 'wait':
        net.run(step.ms, 50);
        break;
      case 'blip': {
        const id = alive[step.who % alive.length] as string;
        net.disconnect(id);
        if (step.offline) net.node(id).setOnline(false, net.now);
        restore.push({
          at: net.now + step.ms,
          undo: () => {
            net.reconnect(id);
            net.nodes.get(id)?.setOnline(true, net.now);
          },
        });
        break;
      }
      case 'cut': {
        const a = alive[step.a % alive.length] as string;
        const b = alive[step.b % alive.length] as string;
        if (a === b) break;
        net.setLink(a, b, false);
        restore.push({ at: net.now + step.ms, undo: () => net.setLink(a, b, true) });
        break;
      }
      case 'killHost': {
        const host = net.hosts().find((id) => id !== killed);
        // Keep at least two players alive.
        if (killed !== null || host === undefined || alive.filter((id) => id !== 'tv').length <= 2)
          break;
        killed = host;
        net.kill(host);
        submitted.delete(host);
        break;
      }
    }
    for (const r of restore.filter((r) => r.at <= net.now)) r.undo();
    restore.splice(0, restore.length, ...restore.filter((r) => r.at > net.now));
  }

  // Heal: no more faults, every link back, everyone online.
  net.faults = { drop: 0, duplicate: 0, maxDelay: 0 };
  for (const r of restore) r.undo();
  for (const id of net.nodes.keys()) {
    net.reconnect(id);
    net.node(id).setOnline(true, net.now);
  }
  net.run(HOST_TIMEOUT_MS * 4);

  const nodes = [...net.nodes.values()];
  // One host, everyone following it.
  const hosts = net.hosts();
  expect(hosts).toHaveLength(1);
  for (const node of nodes) expect(node.hostId).toBe(hosts[0]);
  // Identical logs.
  const hashes = new Set(nodes.map((n) => logHash(n.events)));
  expect(hashes.size).toBe(1);
  const log = nodes[0]?.events ?? [];
  // Nothing doubled: every event id once, seqs 1…n.
  expect(new Set(log.map((e) => e.id)).size).toBe(log.length);
  log.forEach((e, i) => expect(e.seq).toBe(i + 1));
  // Nothing lost: each surviving device's change is in the log or was refused, and nothing waits.
  const inLog = new Set(log.map((e) => e.id));
  for (const [id, mine] of submitted) {
    const node = net.nodes.get(id);
    if (node === undefined) continue;
    expect(node.view().pending).toEqual([]);
    const refused = new Set(
      (net.notices.get(id) ?? []).flatMap((n) => (n.kind === 'rejected' ? [n.id] : [])),
    );
    for (const change of mine) expect(inLog.has(change) || refused.has(change)).toBe(true);
  }
  return { net, log };
}

/** Random scenarios per run (each simulates ~30 s of a room). Raise locally to stress it. */
const RUNS = 120;

describe('room sync under faults', () => {
  it('every device ends with the same log; nothing is lost or doubled', () => {
    let events = 0;
    fc.assert(
      fc.property(scenarioArb, (scenario) => {
        events += run(scenario).log.length;
      }),
      { numRuns: RUNS },
    );
    // Sanity: the scenarios really play (setup alone is 7–8 events per game).
    expect(events / RUNS).toBeGreaterThan(12);
  });

  it('a perfect network loses nothing: every change made is in the log or refused', () => {
    fc.assert(
      fc.property(
        scenarioArb.map((s) => ({
          ...s,
          faults: { drop: 0, duplicate: 0, maxDelay: 0 },
          steps: s.steps.filter((st) => st.kind === 'act' || st.kind === 'wait'),
        })),
        (scenario) => {
          run(scenario);
        },
      ),
      { numRuns: 60 },
    );
  });
});
