/**
 * Property tests for the invariants in docs/SPEC.md → Testing and quality:
 * life = start + Σ deltas not reverted; apply then revert gives the original state; undoing
 * everything returns to the start; snapshot + tail equals a full replay.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { stampEvent, type EventDraft } from './log';
import { canApply } from './reducer';
import { SNAPSHOT_INTERVAL, replay, replayFrom, restore, takeSnapshot } from './replay';
import type { GameState } from './state';
import { lifeDraft, play, revert, startedGame, visible, type Played } from './testkit';
import { TABLE_ACTOR, type GameEvent } from './types';
import { canRevert, undoDraft } from './undo';

/** Abstract commands; each is turned into a valid draft for the current state (or skipped). */
type Command =
  | { kind: 'life'; seat: number; delta: number }
  | { kind: 'undo' }
  | { kind: 'revert'; pick: number }
  | { kind: 'end'; winner: number | null };

const commandArb: fc.Arbitrary<Command> = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.record({
      kind: fc.constant('life' as const),
      seat: fc.integer({ min: 1, max: 8 }),
      delta: fc.integer({ min: -25, max: 25 }).filter((d) => d !== 0),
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
  commands: fc.array(commandArb, { maxLength: 120 }),
});

function toDraft(state: GameState, command: Command): EventDraft | null {
  const seats = state.seats.length;
  switch (command.kind) {
    case 'life':
      return lifeDraft(((command.seat - 1) % seats) + 1, command.delta);
    case 'undo':
      return undoDraft(state, TABLE_ACTOR);
    case 'revert': {
      const ids = Object.keys(state.entries).filter((id) => canRevert(state, id));
      const id = ids[command.pick % Math.max(ids.length, 1)];
      return id === undefined ? null : revert(id);
    }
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
function run(seats: number, startingLife: number, commands: readonly Command[]): Played {
  let game = startedGame(seats, startingLife);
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

describe('reducer invariants', () => {
  it('life = start + sum of the deltas that are not reverted', () => {
    fc.assert(
      fc.property(gameArb, ({ seats, startingLife, commands }) => {
        const { state, events } = run(seats, startingLife, commands);
        const active = activeIds(events);
        for (const seat of state.seats) {
          const sum = events
            .filter((e) => e.type === 'life/changed' && e.payload.seat === seat.id)
            .filter((e) => active.has(e.id))
            .reduce((total, e) => total + (e.type === 'life/changed' ? e.payload.delta : 0), 0);
          expect(seat.life).toBe(startingLife + sum);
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

  it('applying any event and then reverting it gives the original state', () => {
    fc.assert(
      fc.property(gameArb, commandArb, ({ seats, startingLife, commands }, extra) => {
        const before = run(seats, startingLife, commands);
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
      params,
    );
  });

  it('pressing undo until nothing is left returns to the start of the game', () => {
    fc.assert(
      fc.property(gameArb, ({ seats, startingLife, commands }) => {
        let game = run(seats, startingLife, commands);
        let presses = 0;
        for (let draft = undoDraft(game.state, TABLE_ACTOR); draft !== null;) {
          game = play([draft], game);
          draft = undoDraft(game.state, TABLE_ACTOR);
          presses++;
          expect(presses).toBeLessThanOrEqual(game.events.length);
        }
        expect(visible(game.state)).toEqual(visible(startedGame(seats, startingLife).state));
      }),
      params,
    );
  });

  it('replaying the log gives the same state as applying it event by event', () => {
    fc.assert(
      fc.property(gameArb, ({ seats, startingLife, commands }) => {
        const { state, events } = run(seats, startingLife, commands);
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
      fc.property(gameArb, fc.nat(), ({ seats, startingLife, commands }, cutSeed) => {
        const { state, events } = run(seats, startingLife, commands);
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
          commands: fc.array(commandArb, { minLength: 40, maxLength: 260 }),
        }),
        ({ seats, commands }) => {
          const { state, events } = run(seats, 40, commands);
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
});
