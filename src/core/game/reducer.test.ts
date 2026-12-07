import { describe, expect, it } from 'vitest';
import { appendLocal, stampEvent, type EventDraft } from './log';
import {
  GameEventError,
  applyEvent,
  canApply,
  chainBase,
  checkEvent,
  resolveToggle,
} from './reducer';
import { initialState, type GameState } from './state';
import { empty, lifeDraft, play, revert, startedGame, visible } from './testkit';
import {
  EVENT_TYPES,
  IMPLEMENTED_EVENT_TYPES,
  TABLE_ACTOR,
  type GameEvent,
  type SeatId,
} from './types';

function next(state: GameState, draft: EventDraft): GameEvent {
  return stampEvent(state, draft, { id: `x${state.seq + 1}`, at: 5000 });
}

function rejection(state: GameState, draft: EventDraft) {
  return checkEvent(state, next(state, draft));
}

function lifeOf(state: GameState, seat: SeatId) {
  return state.seats.find((s) => s.id === seat)?.life;
}

const created = (startingLife = 40, seatCount = 2) =>
  play([{ type: 'game/created', actor: TABLE_ACTOR, payload: { startingLife, seatCount } }]);

describe('game/created', () => {
  it('creates unconfigured seats with the starting life', () => {
    const { state, events } = created(30, 3);
    expect(state.phase).toBe('setup');
    expect(state.gameId).toBe(events[0]?.id);
    expect(state.createdAt).toBe(1001);
    expect(state.seq).toBe(1);
    expect(state.turn).toBe(0);
    expect(state.seats).toEqual(
      [1, 2, 3].map((id) => ({
        id,
        name: '',
        color: null,
        rosterId: null,
        commanders: [],
        life: 30,
        configured: false,
        commanderDamage: {},
        counters: {},
        customCounters: {},
        citysBlessing: false,
        speed: 0,
        out: null,
      })),
    );
    expect(state).toMatchObject({ monarch: null, initiative: null, dayNight: null });
  });

  it.each([
    [0, 4],
    [1000, 4],
    [20.5, 4],
    [40, 0],
    [40, 9],
    [40, 2.5],
  ])('rejects starting life %s with %s seats', (startingLife, seatCount) => {
    expect(
      rejection(initialState(), {
        type: 'game/created',
        actor: TABLE_ACTOR,
        payload: { startingLife, seatCount },
      }),
    ).toBe('payload');
  });

  it('only happens once', () => {
    const { state } = created();
    expect(
      rejection(state, {
        type: 'game/created',
        actor: TABLE_ACTOR,
        payload: { startingLife: 20, seatCount: 2 },
      }),
    ).toBe('phase');
  });
});

describe('seat/configured', () => {
  const configure = (payload: Record<string, unknown>): EventDraft =>
    ({ type: 'seat/configured', actor: TABLE_ACTOR, payload }) as EventDraft;

  it('stores trimmed name, colour, roster id and commanders', () => {
    const { state } = play(
      [
        configure({
          seat: 2,
          name: '  Anna ',
          color: 'sky',
          rosterId: 'r1',
          commanders: [{ name: 'Krenko' }],
        }),
      ],
      created(),
    );
    expect(state.seats[1]).toMatchObject({
      name: 'Anna',
      color: 'sky',
      rosterId: 'r1',
      commanders: [{ name: 'Krenko' }],
      configured: true,
    });
    expect(state.seats[0]?.configured).toBe(false);
  });

  it('stores up to two commanders with trimmed names and Scryfall ids', () => {
    const { state } = play(
      [
        configure({
          seat: 1,
          name: 'A',
          color: 'red',
          commanders: [{ name: ' Thrasios ', scryfallId: 'id-1' }, { name: '' }],
        }),
      ],
      created(),
    );
    expect(state.seats[0]?.commanders).toEqual([
      { name: 'Thrasios', scryfallId: 'id-1' },
      { name: '' },
    ]);
  });

  it('defaults roster id and commanders', () => {
    const { state } = play([configure({ seat: 1, name: '', color: 'red' })], created());
    expect(state.seats[0]).toMatchObject({ name: '', rosterId: null, commanders: [] });
  });

  it.each([
    [{ seat: 3, name: 'A', color: 'red' }, 'seat'],
    [{ seat: 1.5, name: 'A', color: 'red' }, 'seat'],
    [{ seat: 1, name: 7, color: 'red' }, 'payload'],
    [{ seat: 1, name: 'x'.repeat(25), color: 'red' }, 'payload'],
    [{ seat: 1, name: 'A', color: 'pink' }, 'payload'],
    [{ seat: 1, name: 'A', color: 'red', rosterId: '' }, 'payload'],
    [{ seat: 1, name: 'A', color: 'red', rosterId: 4 }, 'payload'],
    [{ seat: 1, name: 'A', color: 'red', commanders: 'Krenko' }, 'payload'],
    [
      {
        seat: 1,
        name: 'A',
        color: 'red',
        commanders: [{ name: 'a' }, { name: 'b' }, { name: 'c' }],
      },
      'payload',
    ],
    [{ seat: 1, name: 'A', color: 'red', commanders: [null] }, 'payload'],
    [{ seat: 1, name: 'A', color: 'red', commanders: [{ name: 3 }] }, 'payload'],
    [{ seat: 1, name: 'A', color: 'red', commanders: [{ name: 'x'.repeat(81) }] }, 'payload'],
    [{ seat: 1, name: 'A', color: 'red', commanders: [{ name: 'K', scryfallId: '' }] }, 'payload'],
    [{ seat: 1, name: 'A', color: 'red', commanders: [{ name: 'K', scryfallId: 5 }] }, 'payload'],
  ])('rejects %j (%s)', (payload, code) => {
    expect(rejection(created().state, configure(payload))).toBe(code);
  });

  it('is only allowed during setup', () => {
    expect(rejection(startedGame(2).state, configure({ seat: 1, name: 'A', color: 'red' }))).toBe(
      'phase',
    );
  });
});

describe('game/started', () => {
  it('needs every seat configured', () => {
    const { state } = play(
      [
        {
          type: 'seat/configured',
          actor: TABLE_ACTOR,
          payload: { seat: 1, name: '', color: 'red' },
        },
      ],
      created(),
    );
    expect(rejection(state, { type: 'game/started', actor: TABLE_ACTOR, payload: {} })).toBe(
      'seat',
    );
  });

  it('starts turn 1', () => {
    const { state } = startedGame(2);
    expect(state).toMatchObject({ phase: 'playing', turn: 1, startedAt: 1004 });
  });

  it('cannot start twice', () => {
    expect(
      rejection(startedGame(2).state, { type: 'game/started', actor: TABLE_ACTOR, payload: {} }),
    ).toBe('phase');
  });
});

describe('life/changed', () => {
  it('adds the delta to the seat', () => {
    const { state } = play([lifeDraft(1, -7), lifeDraft(2, 3), lifeDraft(1, 2)], startedGame(2));
    expect(lifeOf(state, 1)).toBe(35);
    expect(lifeOf(state, 2)).toBe(43);
  });

  it('allows life below zero and a source seat', () => {
    const { state } = play(
      [{ type: 'life/changed', actor: 2, payload: { seat: 1, delta: -50, source: 2 } }],
      startedGame(2),
    );
    expect(lifeOf(state, 1)).toBe(-10);
  });

  it.each([
    [{ seat: 9, delta: 1 }, 'seat'],
    [{ seat: 1, delta: 1, source: 5 }, 'seat'],
    [{ seat: 1, delta: 0 }, 'payload'],
    [{ seat: 1, delta: 1.5 }, 'payload'],
    [{ seat: 1, delta: 10000 }, 'payload'],
    [{ seat: 1, delta: -10000 }, 'payload'],
  ])('rejects %j (%s)', (payload, code) => {
    expect(
      rejection(startedGame(2).state, {
        type: 'life/changed',
        actor: TABLE_ACTOR,
        payload,
      }),
    ).toBe(code);
  });

  it('is rejected before the game starts', () => {
    expect(rejection(created().state, lifeDraft(1, 1))).toBe('phase');
  });
});

describe('game/ended', () => {
  const end = (payload: Record<string, unknown>): EventDraft =>
    ({ type: 'game/ended', actor: TABLE_ACTOR, payload }) as EventDraft;

  it('ends with a winner', () => {
    const { state } = play([end({ reason: 'manual', winner: 2 })], startedGame(2));
    expect(state).toMatchObject({
      phase: 'ended',
      endedAt: 1005,
      result: { reason: 'manual', winner: 2 },
    });
  });

  it('ends without a winner', () => {
    const { state } = play([end({ reason: 'abandoned' })], startedGame(2));
    expect(state.result).toEqual({ reason: 'abandoned', winner: null });
  });

  it.each([
    [{ reason: 'bored' }, 'payload'],
    [{ reason: 'manual', winner: 3 }, 'seat'],
  ])('rejects %j (%s)', (payload, code) => {
    expect(rejection(startedGame(2).state, end(payload))).toBe(code);
  });

  it('blocks further play until it is undone', () => {
    const { state } = play([end({ reason: 'manual' })], startedGame(2));
    expect(rejection(state, lifeDraft(1, -1))).toBe('phase');
    expect(rejection(state, end({ reason: 'manual' }))).toBe('phase');
  });
});

describe('event/reverted', () => {
  it('undoes a life change and keeps both events in the log', () => {
    const game = play([lifeDraft(1, -5)], startedGame(2));
    const target = game.events.at(-1)?.id as string;
    const { state, events } = play([revert(target)], game);
    expect(lifeOf(state, 1)).toBe(40);
    expect(state.entries[target]?.blockers).toBe(1);
    expect(events).toHaveLength(game.events.length + 1);
  });

  it('reverting a revert re-applies the original (redo), and so on', () => {
    let game = play([lifeDraft(1, -5)], startedGame(2));
    const original = game.events.at(-1)?.id as string;
    game = play([revert(original)], game);
    const undo = game.events.at(-1)?.id as string;
    game = play([revert(undo)], game);
    const redo = game.events.at(-1)?.id as string;
    expect(lifeOf(game.state, 1)).toBe(35);
    expect(game.state.entries[original]?.blockers).toBe(0);
    expect(game.state.entries[undo]?.blockers).toBe(1);
    game = play([revert(redo)], game);
    expect(lifeOf(game.state, 1)).toBe(40);
    expect(game.state.entries[original]?.blockers).toBe(1);
    expect(game.state.entries[undo]?.blockers).toBe(0);
  });

  it('reverts an older event without touching later ones', () => {
    const game = play([lifeDraft(1, -5), lifeDraft(1, -3), lifeDraft(2, 4)], startedGame(2));
    const first = game.events[game.events.length - 3]?.id as string;
    const { state } = play([revert(first)], game);
    expect(lifeOf(state, 1)).toBe(37);
    expect(lifeOf(state, 2)).toBe(44);
  });

  it('reopens an ended game', () => {
    const game = play(
      [lifeDraft(1, -2), { type: 'game/ended', actor: TABLE_ACTOR, payload: { reason: 'manual' } }],
      startedGame(2),
    );
    const end = game.events.at(-1)?.id as string;
    const { state } = play([revert(end)], game);
    expect(state).toMatchObject({ phase: 'playing', result: null, endedAt: null });
    expect(visible(state)).toEqual(visible(play([lifeDraft(1, -2)], startedGame(2)).state));
  });

  it('cannot revert a life change while the game is over, but can reopen it', () => {
    const game = play(
      [lifeDraft(1, -2), { type: 'game/ended', actor: TABLE_ACTOR, payload: { reason: 'manual' } }],
      startedGame(2),
    );
    const life = game.events.at(-2)?.id as string;
    expect(rejection(game.state, revert(life))).toBe('phase');
  });

  it('cannot redo an old game end while another end is active', () => {
    let game = play(
      [{ type: 'game/ended', actor: TABLE_ACTOR, payload: { reason: 'manual' } }],
      startedGame(2),
    );
    const firstEnd = game.events.at(-1)?.id as string;
    game = play([revert(firstEnd)], game);
    const reopen = game.events.at(-1)?.id as string;
    game = play(
      [{ type: 'game/ended', actor: TABLE_ACTOR, payload: { reason: 'manual', winner: 1 } }],
      game,
    );
    // Reverting the "reopen" would end the game again: not while it is already over.
    expect(rejection(game.state, revert(reopen))).toBe('phase');
  });

  it.each([
    ['unknown event', () => startedGame(2).state, 'nope', 'target'],
    ['a setup event', () => startedGame(2).state, 'e1', 'target'],
  ])('rejects %s', (_name, state, id, code) => {
    expect(rejection(state(), revert(id))).toBe(code);
  });

  it('rejects reverting the same event twice', () => {
    const game = play([lifeDraft(1, -5)], startedGame(2));
    const target = game.events.at(-1)?.id as string;
    const after = play([revert(target)], game);
    expect(rejection(after.state, revert(target))).toBe('alreadyReverted');
  });

  it('is rejected during setup', () => {
    expect(rejection(created().state, revert('e1'))).toBe('phase');
  });

  it('resolveToggle follows a revert chain', () => {
    let game = play([lifeDraft(1, -5)], startedGame(2));
    const original = game.events.at(-1)?.id as string;
    game = play([revert(original)], game);
    const undo = game.events.at(-1)?.id as string;
    expect(resolveToggle(game.state.entries, undo, false)).toMatchObject({
      entry: { event: { id: original } },
      active: true,
    });
    expect(resolveToggle(game.state.entries, original, false)?.active).toBe(false);
    expect(chainBase(game.state.entries, undo)).toMatchObject({
      entry: { event: { id: original } },
      depth: 1,
    });
  });

  it('an event undone twice (after a redo) stays undone until both undos are undone', () => {
    // +1, undo it (R1), redo (R2 reverts R1), undo again (R3 reverts +1 directly).
    let game = play([lifeDraft(1, 1)], startedGame(1, 20));
    const life = game.events.at(-1)?.id as string;
    game = play([revert(life)], game);
    const r1 = game.events.at(-1)?.id as string;
    game = play([revert(r1)], game);
    const r2 = game.events.at(-1)?.id as string;
    game = play([revert(life)], game);
    const r3 = game.events.at(-1)?.id as string;
    expect(lifeOf(game.state, 1)).toBe(20);
    // Undoing the redo makes R1 block +1 again: +1 now has two blockers, nothing visible changes.
    expect(resolveToggle(game.state.entries, r2, false)).toBeNull();
    game = play([revert(r2)], game);
    expect(lifeOf(game.state, 1)).toBe(20);
    expect(game.state.entries[life]?.blockers).toBe(2);
    // Undoing R3 leaves R1 blocking: still 20. Undoing R1 too brings the +1 back.
    game = play([revert(r3)], game);
    expect(lifeOf(game.state, 1)).toBe(20);
    game = play([revert(r1)], game);
    expect(lifeOf(game.state, 1)).toBe(21);
  });

  it('a revert that changes nothing visible is only allowed while playing', () => {
    let game = play([lifeDraft(1, 1)], startedGame(1, 20));
    const life = game.events.at(-1)?.id as string;
    game = play([revert(life)], game);
    const r1 = game.events.at(-1)?.id as string;
    game = play([revert(r1), revert(life)], game);
    const r2 = game.events.at(-2)?.id as string;
    game = play([{ type: 'game/ended', actor: TABLE_ACTOR, payload: { reason: 'manual' } }], game);
    expect(rejection(game.state, revert(r2))).toBe('phase');
  });
});

describe('common checks', () => {
  it('requires the next seq', () => {
    const { state } = startedGame(2);
    const event = next(state, lifeDraft(1, 1));
    expect(checkEvent(state, { ...event, seq: state.seq + 2 })).toBe('seq');
    expect(checkEvent(state, { ...event, seq: state.seq })).toBe('seq');
  });

  it('rejects a missing payload', () => {
    const { state } = startedGame(2);
    const event = { ...next(state, lifeDraft(1, 1)), payload: null } as unknown as GameEvent;
    expect(checkEvent(state, event)).toBe('payload');
  });

  it('accepts the table or an existing seat as actor', () => {
    const { state } = startedGame(2);
    expect(canApply(state, next(state, { ...lifeDraft(1, 1), actor: 2 }))).toBe(true);
    expect(checkEvent(state, next(state, { ...lifeDraft(1, 1), actor: 3 }))).toBe('actor');
  });

  it('rejects a duplicate event id', () => {
    const game = play([lifeDraft(1, 1)], startedGame(2));
    const used = game.events.at(-1)?.id as string;
    const event = { ...next(game.state, lifeDraft(1, 1)), id: used };
    expect(checkEvent(game.state, event)).toBe('duplicateId');
  });

  it.each(EVENT_TYPES.filter((t) => !(IMPLEMENTED_EVENT_TYPES as readonly string[]).includes(t)))(
    '%s is typed but not implemented until P3',
    (type) => {
      const { state } = startedGame(2);
      const draft = { type, actor: TABLE_ACTOR, payload: {} } as unknown as EventDraft;
      expect(checkEvent(state, next(state, draft))).toBe('unsupported');
    },
  );

  it('applyEvent throws a GameEventError with the code and never mutates', () => {
    const { state } = startedGame(2);
    const frozen = structuredClone(state);
    const event = next(state, lifeDraft(7, 1));
    expect(() => applyEvent(state, event)).toThrow(GameEventError);
    try {
      applyEvent(state, event);
    } catch (error) {
      expect(error).toMatchObject({ code: 'seat', event, name: 'GameEventError' });
      expect((error as Error).message).toContain('life/changed');
    }
    applyEvent(state, next(state, lifeDraft(1, -3)));
    expect(state).toEqual(frozen);
  });

  it('appendLocal stamps seq, turn, id and time', () => {
    const { state } = startedGame(2);
    const { event } = appendLocal(state, lifeDraft(2, -1), { id: 'abc', at: 42 });
    expect(event).toEqual({
      id: 'abc',
      at: 42,
      seq: state.seq + 1,
      turn: 1,
      actor: TABLE_ACTOR,
      type: 'life/changed',
      payload: { seat: 2, delta: -1 },
    });
  });

  it('starts empty', () => {
    expect(empty().state).toEqual(initialState());
    expect(initialState().phase).toBe('empty');
  });
});
