/**
 * Property tests for the invariants in docs/SPEC.md → Testing and quality:
 * life = start − damage (incl. commander damage) + healing over the events not reverted; commander
 * damage never double-counts and partners never merge; apply then revert gives the original
 * state for every event type; undoing everything returns to the start; table actions equal the
 * sum of their changes; knockout suggestions match the thresholds exactly; snapshot + tail
 * equals a full replay.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  LETHAL_COMMANDER_DAMAGE,
  LETHAL_POISON,
  confirmDraft,
  pendingSuggestions,
  suggestions,
  type KnockoutSuggestion,
} from '../rules/knockout';
import { manaKey } from './counters';
import {
  blessingDraft,
  commanderDamageDraft,
  counterDraft,
  counterNameDraft,
  eliminateDraft,
  reviveDraft,
  seatTokenDraft,
  speedDraft,
  passTurnDraft,
  tableActionDraft,
  taxDraft,
  toggleDayNightDraft,
} from './drafts';
import { stampEvent, type EventDraft } from './log';
import { applyEvent, canApply } from './reducer';
import { SNAPSHOT_INTERVAL, replay, replayFrom, restore, takeSnapshot } from './replay';
import { commanderCount, getSeat, initialState, isAlive, type GameState } from './state';
import { PARTNERS, lifeDraft, play, revert, setupFor, visible, type Played } from './testkit';
import { setupDrafts } from './setup';
import {
  BASIC_COUNTERS,
  MANA_COLORS,
  TABLE_ACTION_KINDS,
  TABLE_ACTOR,
  type CounterKey,
  type EliminationCause,
  type EventType,
  type GameEvent,
  type GameEventOf,
  type SeatId,
} from './types';
import { canRevert, undoDraft } from './undo';

/** Abstract commands; each is turned into a valid draft for the current state (or skipped). */
type Command =
  | { kind: 'life'; seat: number; delta: number }
  | { kind: 'cmdr'; target: number; from: number; idx: number; amount: number }
  | { kind: 'counter'; seat: number; pick: number; delta: number }
  | { kind: 'name'; seat: number; id: number; name: string | null }
  | { kind: 'token'; pick: number; seat: number; value: number }
  | { kind: 'eliminate'; seat: number; cause: EliminationCause; by: number | null }
  | { kind: 'revive'; seat: number }
  | { kind: 'confirm'; pick: number }
  | { kind: 'table'; action: number; from: number; mask: number; amount: number }
  | { kind: 'pass'; extra: boolean }
  | { kind: 'undo' }
  | { kind: 'revert'; pick: number }
  | { kind: 'end'; winner: number | null };

const seatArb = fc.integer({ min: 1, max: 8 });
const COUNTER_KEYS: readonly CounterKey[] = [
  ...BASIC_COUNTERS,
  ...MANA_COLORS.map(manaKey),
  'tax:0',
  'tax:1',
  'custom:c0',
  'custom:c1',
];

const commandArb: fc.Arbitrary<Command> = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.record({
      kind: fc.constant('life' as const),
      seat: seatArb,
      delta: fc.integer({ min: -25, max: 25 }).filter((d) => d !== 0),
    }),
  },
  {
    weight: 5,
    arbitrary: fc.record({
      kind: fc.constant('cmdr' as const),
      target: seatArb,
      from: seatArb,
      idx: fc.integer({ min: 0, max: 1 }),
      amount: fc.integer({ min: -8, max: 22 }).filter((d) => d !== 0),
    }),
  },
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant('counter' as const),
      seat: seatArb,
      pick: fc.nat(),
      delta: fc.integer({ min: -4, max: 11 }).filter((d) => d !== 0),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant('name' as const),
      seat: seatArb,
      id: fc.integer({ min: 0, max: 1 }),
      name: fc.option(fc.constantFrom('Clue', 'Food', 'Treasure'), { freq: 3 }),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant('token' as const),
      pick: fc.nat(),
      seat: seatArb,
      value: fc.integer({ min: -1, max: 5 }),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant('eliminate' as const),
      seat: seatArb,
      cause: fc.constantFrom<EliminationCause>('life', 'commander', 'poison', 'concede', 'other'),
      by: fc.option(seatArb),
    }),
  },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('revive' as const), seat: seatArb }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('confirm' as const), pick: fc.nat() }) },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant('table' as const),
      action: fc.nat(),
      from: seatArb,
      mask: fc.nat({ max: 255 }),
      amount: fc.integer({ min: 1, max: 12 }),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant('pass' as const),
      extra: fc.constantFrom(false, false, false, true),
    }),
  },
  { weight: 2, arbitrary: fc.constant({ kind: 'undo' as const }) },
  {
    weight: 2,
    arbitrary: fc.record({ kind: fc.constant('revert' as const), pick: fc.nat() }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant('end' as const),
      winner: fc.option(fc.integer({ min: 1, max: 8 })),
    }),
  },
);

const gameArb = fc.record({
  seats: fc.integer({ min: 1, max: 8 }),
  startingLife: fc.constantFrom(20, 30, 40, 1, 999),
  /** Bit n set: seat n+1 has partners. */
  partners: fc.nat({ max: 255 }),
  commands: fc.array(commandArb, { maxLength: 120, size: 'max' }),
});

const T = TABLE_ACTOR;

function startedWith(seats: number, startingLife: number, partners: number): Played {
  const commanders = Array.from({ length: seats }, (_, i) =>
    (partners >> i) & 1 ? PARTNERS : [{ name: `C${i + 1}` }],
  );
  return play(setupDrafts(setupFor(seats, startingLife, commanders)));
}

function tokenDraft(state: GameState, command: Extract<Command, { kind: 'token' }>, seat: SeatId) {
  switch (command.pick % 5) {
    case 0:
      return seatTokenDraft(state, 'monarch', command.value < 0 ? null : seat, T);
    case 1:
      return seatTokenDraft(state, 'initiative', command.value < 0 ? null : seat, T);
    case 2:
      return toggleDayNightDraft(state, T);
    case 3:
      return blessingDraft(state, seat, command.value % 2 !== 0, T);
    default:
      return speedDraft(state, seat, command.value, T);
  }
}

function toDraft(state: GameState, command: Command): EventDraft | null {
  const seats = state.seats.length;
  const seatOf = (n: number): SeatId => ((n - 1) % seats) + 1;
  switch (command.kind) {
    case 'life':
      return lifeDraft(seatOf(command.seat), command.delta);
    case 'cmdr': {
      const from = seatOf(command.from);
      const source = getSeat(state, from);
      const idx = source === undefined ? 0 : command.idx % commanderCount(source);
      return commanderDamageDraft(seatOf(command.target), from, idx, command.amount, T);
    }
    case 'counter': {
      const counter = COUNTER_KEYS[command.pick % COUNTER_KEYS.length] as CounterKey;
      return counter.startsWith('tax:')
        ? taxDraft(seatOf(command.seat), Number(counter.slice(4)), Math.sign(command.delta), T)
        : counterDraft(seatOf(command.seat), counter, command.delta, T);
    }
    case 'name':
      return counterNameDraft(seatOf(command.seat), `c${command.id}`, command.name, T);
    case 'token':
      return tokenDraft(state, command, seatOf(command.seat));
    case 'eliminate':
      return eliminateDraft(
        seatOf(command.seat),
        command.cause,
        command.by === null ? null : seatOf(command.by),
        T,
      );
    case 'revive':
      return reviveDraft(seatOf(command.seat), T);
    case 'confirm': {
      const open = pendingSuggestions(state, {});
      const pick = open[command.pick % Math.max(open.length, 1)];
      return pick === undefined ? null : confirmDraft(pick, T);
    }
    case 'table': {
      const kind = TABLE_ACTION_KINDS[
        command.action % TABLE_ACTION_KINDS.length
      ] as (typeof TABLE_ACTION_KINDS)[number];
      const targets = state.seats.filter((s) => (command.mask >> (s.id - 1)) & 1).map((s) => s.id);
      return tableActionDraft(state, kind, seatOf(command.from), command.amount, targets, T);
    }
    case 'undo':
      return undoDraft(state, TABLE_ACTOR);
    case 'revert': {
      const ids = Object.keys(state.entries).filter((id) => canRevert(state, id));
      const id = ids[command.pick % Math.max(ids.length, 1)];
      return id === undefined ? null : revert(id);
    }
    case 'pass':
      return passTurnDraft(state, T, command.extra);
    case 'end':
      return {
        type: 'game/ended',
        actor: TABLE_ACTOR,
        payload:
          command.winner === null
            ? { reason: 'manual' }
            : { reason: 'manual', winner: ((command.winner - 1) % seats) + 1 },
      };
  }
}

/** Plays the commands that are valid at their moment; invalid ones are skipped. */
function run(
  seats: number,
  startingLife: number,
  commands: readonly Command[],
  partners = 0,
): Played {
  let game = startedWith(seats, startingLife, partners);
  for (const command of commands) {
    const draft = toDraft(game.state, command);
    if (draft === null) continue;
    const event = stampEvent(game.state, draft, { id: 'probe', at: 0 });
    if (!canApply(game.state, { ...event, id: `p${event.seq}` })) continue;
    game = play([draft], game);
  }
  return game;
}

/**
 * Independent oracle for "not reverted", from the final log only: an event is active when no
 * active revert targets it.
 */
function activeIds(events: readonly GameEvent[]): Set<string> {
  const revertsOf = new Map<string, string[]>();
  for (const e of events) {
    if (e.type === 'event/reverted') {
      revertsOf.set(e.payload.eventId, [...(revertsOf.get(e.payload.eventId) ?? []), e.id]);
    }
  }
  const memo = new Map<string, boolean>();
  const isActive = (id: string): boolean => {
    const known = memo.get(id);
    if (known !== undefined) return known;
    const result = !(revertsOf.get(id) ?? []).some(isActive);
    memo.set(id, result);
    return result;
  };
  return new Set(events.filter((e) => isActive(e.id)).map((e) => e.id));
}

const params = { numRuns: 200 };

/** States before each event (index i = state the event at i was applied to). */
function statesBefore(events: readonly GameEvent[]): GameState[] {
  const out: GameState[] = [];
  let state = initialState();
  for (const e of events) {
    out.push(state);
    state = applyEvent(state, e);
  }
  return out;
}

/** Life changes of a table action, computed independently from the state it was applied to. */
function tableChanges(before: GameState, e: GameEventOf<'table/action'>): Map<SeatId, number> {
  const { kind, from, targets, amount } = e.payload;
  const hit = targets.filter((t) => getSeat(before, t)?.out === null);
  const net = new Map<SeatId, number>();
  for (const t of hit) net.set(t, (net.get(t) ?? 0) - amount);
  if (kind === 'drain' || kind === 'lifelink') {
    net.set(from, (net.get(from) ?? 0) + amount * hit.length);
  }
  return net;
}

describe('reducer invariants', () => {
  it('life = start − damage (incl. commander damage) + healing, over what is not reverted', () => {
    fc.assert(
      fc.property(gameArb, ({ seats, startingLife, partners, commands }) => {
        const { state, events } = run(seats, startingLife, commands, partners);
        const active = activeIds(events);
        const before = statesBefore(events);
        for (const seat of state.seats) {
          let expected = startingLife;
          events.forEach((e, i) => {
            if (!active.has(e.id)) return;
            if (e.type === 'life/changed' && e.payload.seat === seat.id) {
              expected += e.payload.delta;
            }
            if (e.type === 'cmdr/damage' && e.payload.target === seat.id) {
              expected -= e.payload.amount;
            }
            if (e.type === 'table/action') {
              expected += tableChanges(before[i] as GameState, e).get(seat.id) ?? 0;
            }
          });
          expect(seat.life).toBe(expected);
        }
        for (const [id, entry] of Object.entries(state.entries)) {
          expect(entry.blockers === 0).toBe(active.has(id));
          expect(entry.blockers).toBeGreaterThanOrEqual(0);
        }
        const ended = events.filter((e) => e.type === 'game/ended' && active.has(e.id));
        expect(state.phase).toBe(ended.length > 0 ? 'ended' : 'playing');
        expect(ended.length).toBeLessThanOrEqual(1);
      }),
      params,
    );
  });

  it('commander damage never double-counts, partners never merge, counters match their events', () => {
    fc.assert(
      fc.property(gameArb, ({ seats, startingLife, partners, commands }) => {
        const { state, events } = run(seats, startingLife, commands, partners);
        const active = activeIds(events);
        for (const seat of state.seats) {
          const damage: Record<string, number> = {};
          const counters: Record<string, number> = {};
          for (const e of events) {
            if (!active.has(e.id)) continue;
            if (e.type === 'cmdr/damage' && e.payload.target === seat.id) {
              const key = `${e.payload.fromSeat}:${e.payload.commanderIdx}`;
              damage[key] = (damage[key] ?? 0) + e.payload.amount;
            }
            if (e.type === 'counter/changed' && e.payload.seat === seat.id) {
              counters[e.payload.counter] = (counters[e.payload.counter] ?? 0) + e.payload.delta;
            }
          }
          const nonZero = (r: Record<string, number>) =>
            Object.fromEntries(Object.entries(r).filter(([, v]) => v !== 0));
          // One entry per source commander, each exactly the sum of its own events.
          expect(seat.commanderDamage).toEqual(nonZero(damage));
          expect(seat.counters).toEqual(nonZero(counters));
          for (const [key, value] of Object.entries(seat.commanderDamage)) {
            const [from, idx] = key.split(':').map(Number) as [number, number];
            expect(value).toBeGreaterThan(0);
            expect(from).not.toBe(seat.id);
            expect(idx).toBeLessThan(commanderCount(getSeat(state, from) as never));
          }
          for (const value of Object.values(seat.counters)) expect(value).toBeGreaterThan(0);
          expect(seat.speed).toBeGreaterThanOrEqual(0);
          expect(seat.speed).toBeLessThanOrEqual(4);
        }
      }),
      params,
    );
  });

  it('tokens, names and knockouts hold the value of their newest event that is not reverted', () => {
    fc.assert(
      fc.property(gameArb, ({ seats, startingLife, partners, commands }) => {
        const { state, events } = run(seats, startingLife, commands, partners);
        const active = activeIds(events);
        const live = events.filter((e) => active.has(e.id));
        const newest = <E extends GameEvent>(match: (e: GameEvent) => e is E): E | undefined =>
          live.filter(match).at(-1);
        const move = (e: GameEvent): e is GameEventOf<'token/moved'> => e.type === 'token/moved';
        expect(state.monarch).toBe(
          newest((e): e is GameEventOf<'token/moved'> => move(e) && e.payload.token === 'monarch')
            ?.payload.to ?? null,
        );
        expect(state.initiative).toBe(
          newest(
            (e): e is GameEventOf<'token/moved'> => move(e) && e.payload.token === 'initiative',
          )?.payload.to ?? null,
        );
        expect(state.dayNight).toBe(
          newest((e): e is GameEventOf<'token/moved'> => move(e) && e.payload.token === 'dayNight')
            ?.payload.to ?? null,
        );
        for (const seat of state.seats) {
          const out = newest(
            (e): e is GameEventOf<'player/eliminated'> | GameEventOf<'player/revived'> =>
              (e.type === 'player/eliminated' || e.type === 'player/revived') &&
              e.payload.seat === seat.id,
          );
          expect(seat.out === null).toBe(out === undefined || out.type === 'player/revived');
          if (out?.type === 'player/eliminated') {
            expect(seat.out).toEqual({
              cause: out.payload.cause,
              by: out.payload.by ?? null,
              seq: out.seq,
              at: out.at,
            });
          }
        }
      }),
      params,
    );
  });

  it('the active seat and turn number follow the passes in effect', () => {
    fc.assert(
      fc.property(gameArb, ({ seats, startingLife, partners, commands }) => {
        const { state, events } = run(seats, startingLife, commands, partners);
        const active = activeIds(events);
        const passes = events.filter(
          (e): e is GameEventOf<'turn/passed'> => e.type === 'turn/passed' && active.has(e.id),
        );
        expect(state.turn).toBe(1 + passes.length);
        expect(state.activeSeat).toBe(passes.at(-1)?.payload.to ?? 1);
        // The passes in effect form a chain: each starts where the previous one ended.
        passes.forEach((p, i) => expect(p.payload.from).toBe(passes[i - 1]?.payload.to ?? 1));
        expect(state.turnStartedAt).toBe(passes.at(-1)?.at ?? state.startedAt);
      }),
      params,
    );
  });

  it('applying any event and then reverting it gives the original state', () => {
    fc.assert(
      fc.property(gameArb, commandArb, ({ seats, startingLife, partners, commands }, extra) => {
        const before = run(seats, startingLife, commands, partners);
        const draft = toDraft(before.state, extra);
        fc.pre(draft !== null);
        const probe = stampEvent(before.state, draft, { id: 'probe', at: 0 });
        fc.pre(canApply(before.state, probe));
        const applied = play([draft], before);
        const id = applied.events.at(-1)?.id as string;
        expect(canRevert(applied.state, id)).toBe(true);
        const reverted = play([revert(id)], applied);
        expect(visible(reverted.state)).toEqual(visible(before.state));
      }),
      { numRuns: 400 },
    );
  });

  it('undo of every event type restores the state before it', () => {
    const types = new Set<EventType>();
    fc.assert(
      fc.property(
        gameArb,
        fc.array(commandArb, { minLength: 1, maxLength: 20, size: 'max' }),
        (game, extras) => {
          let current = run(game.seats, game.startingLife, game.commands, game.partners);
          for (const extra of extras) {
            const draft = toDraft(current.state, extra);
            if (draft === null) continue;
            const probe = stampEvent(current.state, draft, { id: 'probe', at: 0 });
            if (!canApply(current.state, probe)) continue;
            const applied = play([draft], current);
            const id = applied.events.at(-1)?.id as string;
            // The Undo button targets the event just applied (an undo is undone by a redo).
            if (draft.type !== 'event/reverted') {
              expect(undoDraft(applied.state, T)?.payload.eventId).toBe(id);
            }
            const undone = play([revert(id)], applied);
            expect(visible(undone.state)).toEqual(visible(current.state));
            types.add(draft.type);
            current = applied;
          }
        },
      ),
      { numRuns: 300 },
    );
    // The generator reaches every revertible event type.
    expect([...types].sort()).toEqual(
      [
        'cmdr/damage',
        'counter/changed',
        'counter/named',
        'game/ended',
        'life/changed',
        'player/eliminated',
        'player/revived',
        'table/action',
        'token/moved',
        'turn/passed',
        'event/reverted',
      ].sort(),
    );
  });

  it('pressing undo until nothing is left returns to the start of the game', () => {
    fc.assert(
      fc.property(gameArb, ({ seats, startingLife, partners, commands }) => {
        let game = run(seats, startingLife, commands, partners);
        let presses = 0;
        for (let draft = undoDraft(game.state, TABLE_ACTOR); draft !== null;) {
          game = play([draft], game);
          draft = undoDraft(game.state, TABLE_ACTOR);
          presses++;
          expect(presses).toBeLessThanOrEqual(game.events.length);
        }
        expect(visible(game.state)).toEqual(
          visible(startedWith(seats, startingLife, partners).state),
        );
      }),
      params,
    );
  });

  it('a table action equals the sum of its individual life changes', () => {
    fc.assert(
      fc.property(
        gameArb,
        fc.record({
          action: fc.nat(),
          from: seatArb,
          mask: fc.nat({ max: 255 }),
          amount: fc.integer({ min: 1, max: 30 }),
        }),
        ({ seats, startingLife, partners, commands }, a) => {
          const before = run(seats, startingLife, commands, partners);
          const draft = toDraft(before.state, { kind: 'table', ...a });
          fc.pre(draft !== null && draft.type === 'table/action');
          const probe = stampEvent(before.state, draft, { id: 'probe', at: 0 });
          fc.pre(canApply(before.state, probe));
          const applied = play([draft], before);
          const changes = tableChanges(before.state, probe as GameEventOf<'table/action'>);
          const singles = play(
            [...changes].filter(([, d]) => d !== 0).map(([seat, delta]) => lifeDraft(seat, delta)),
            before,
          );
          expect(applied.state.seats.map((s) => s.life)).toEqual(
            singles.state.seats.map((s) => s.life),
          );
          // Only the targets and the caster change, and only when they are in the game.
          for (const seat of applied.state.seats) {
            const was = getSeat(before.state, seat.id);
            if (!changes.has(seat.id)) expect(seat.life).toBe(was?.life);
          }
        },
      ),
      params,
    );
  });

  it('knockout suggestions match the thresholds exactly', () => {
    fc.assert(
      fc.property(gameArb, ({ seats, startingLife, partners, commands }) => {
        const { state } = run(seats, startingLife, commands, partners);
        const found = suggestions(state);
        if (state.phase !== 'playing') {
          expect(found).toEqual([]);
          return;
        }
        const knockouts = found.filter((s): s is KnockoutSuggestion => s.kind === 'eliminate');
        const expected = state.seats
          .filter(isAlive)
          .filter(
            (s) =>
              s.life <= 0 ||
              (s.counters.poison ?? 0) >= LETHAL_POISON ||
              Object.values(s.commanderDamage).some((d) => d >= LETHAL_COMMANDER_DAMAGE),
          )
          .map((s) => s.id);
        expect(knockouts.map((k) => k.seat)).toEqual(expected);
        for (const k of knockouts) {
          const seat = getSeat(state, k.seat);
          const lethalCmdr = Object.values(seat?.commanderDamage ?? {}).some(
            (d) => d >= LETHAL_COMMANDER_DAMAGE,
          );
          const poisoned = (seat?.counters.poison ?? 0) >= LETHAL_POISON;
          expect(k.cause).toBe(lethalCmdr ? 'commander' : poisoned ? 'poison' : 'life');
        }
        const alive = state.seats.filter(isAlive);
        const over = state.seats.length === 1 ? alive.length === 0 : alive.length <= 1;
        const end = found.find((s) => s.kind === 'end');
        expect(end !== undefined).toBe(over);
        if (end?.kind === 'end') expect(end.winner).toBe(alive[0]?.id ?? null);
      }),
      params,
    );
  });

  it('replaying the log gives the same state as applying it event by event', () => {
    fc.assert(
      fc.property(gameArb, ({ seats, startingLife, partners, commands }) => {
        const { state, events } = run(seats, startingLife, commands, partners);
        expect(replay(events)).toEqual(state);
        // Plain data: survives the structured clone IndexedDB does.
        expect(structuredClone(state)).toEqual(state);
        expect(JSON.parse(JSON.stringify(state))).toEqual(state);
      }),
      params,
    );
  });

  it('a snapshot at any point plus the tail equals the full replay', () => {
    fc.assert(
      fc.property(gameArb, fc.nat(), ({ seats, startingLife, partners, commands }, cutSeed) => {
        const { state, events } = run(seats, startingLife, commands, partners);
        const cut = cutSeed % (events.length + 1);
        const snapshot = takeSnapshot(structuredClone(replay(events.slice(0, cut))));
        expect(replayFrom(snapshot, events.slice(cut))).toEqual(state);
      }),
      params,
    );
  });

  it('restore uses the newest stored snapshot and matches the full replay', () => {
    fc.assert(
      fc.property(
        fc.record({
          seats: fc.integer({ min: 1, max: 8 }),
          partners: fc.nat({ max: 255 }),
          commands: fc.array(commandArb, { minLength: 40, maxLength: 260, size: 'max' }),
        }),
        ({ seats, partners, commands }) => {
          const { state, events } = run(seats, 40, commands, partners);
          const snapshots = [];
          for (let seq = SNAPSHOT_INTERVAL; seq <= events.length; seq += SNAPSHOT_INTERVAL) {
            snapshots.push(takeSnapshot(replay(events.slice(0, seq))));
          }
          expect(restore(events, snapshots)).toEqual(state);
        },
      ),
      { numRuns: 60 },
    );
  });

  it('the generator plays long games that reach every rule (sanity check of the properties)', () => {
    const sample = fc.sample(gameArb, { numRuns: 300, seed: 42 });
    let applied = 0;
    const seen = new Set<string>();
    for (const { seats, startingLife, partners, commands } of sample) {
      const { state, events } = run(seats, startingLife, commands, partners);
      applied += events.length;
      for (const s of suggestions(state)) seen.add(s.kind === 'end' ? 'end' : s.cause);
      for (const seat of state.seats) if (seat.out !== null) seen.add(`out:${seat.out.cause}`);
      if (state.phase === 'ended') seen.add('ended');
    }
    expect(applied / sample.length).toBeGreaterThan(30);
    expect([...seen].sort()).toEqual(
      [
        'commander',
        'end',
        'ended',
        'life',
        'out:commander',
        'out:concede',
        'out:life',
        'out:other',
        'out:poison',
        'poison',
      ].sort(),
    );
  });
});
