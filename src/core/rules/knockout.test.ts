import { describe, expect, it } from 'vitest';
import {
  commanderDamageDraft as cmdr,
  counterDraft,
  eliminateDraft,
  reviveDraft,
} from '../game/drafts';
import type { EventDraft } from '../game/log';
import { PARTNERS, lifeDraft, play, seatOf, startedGame, type Played } from '../game/testkit';
import { TABLE_ACTOR } from '../game/types';
import {
  LETHAL_COMMANDER_DAMAGE,
  LETHAL_POISON,
  confirmDraft,
  dismiss,
  dismissNew,
  endSuggestion,
  lethalConditions,
  pendingSuggestions,
  pruneDismissals,
  suggestions,
  type KnockoutSuggestion,
} from './knockout';

const T = TABLE_ACTOR;

function after(drafts: EventDraft[], game: Played = startedGame(4)) {
  return play(drafts, game).state;
}

describe('knockout thresholds', () => {
  it.each([
    [1, []],
    [0, ['life']],
    [-3, ['life']],
  ])('life %i', (life, causes) => {
    const state = after([lifeDraft(1, life - 40)]);
    expect(suggestions(state).map((s) => (s as KnockoutSuggestion).cause)).toEqual(causes);
  });

  it.each([
    [20, false],
    [21, true],
    [30, true],
  ])('commander damage %i from one commander', (damage, lethal) => {
    const state = after([cmdr(1, 2, 0, damage, T)], startedGame(4, 99));
    const s = suggestions(state);
    expect(s.length > 0).toBe(lethal);
    if (lethal) {
      expect(s[0]).toMatchObject({ kind: 'eliminate', seat: 1, cause: 'commander', by: 2 });
    }
  });

  it.each([
    [9, false],
    [10, true],
    [11, true],
  ])('poison %i', (poison, lethal) => {
    const state = after([counterDraft(3, 'poison', poison, T)]);
    expect(suggestions(state)).toEqual(
      lethal
        ? [
            expect.objectContaining({
              seat: 3,
              cause: 'poison',
              by: null,
              signature: `poison=${poison}`,
            }),
          ]
        : [],
    );
  });

  it('11 + 10 from two partners is not lethal; 21 from one partner is', () => {
    const game = startedGame(2, 99, [[], PARTNERS]);
    const split = after([cmdr(1, 2, 0, 11, T), cmdr(1, 2, 1, 10, T)], game);
    expect(seatOf(split, 1).commanderDamage).toEqual({ '2:0': 11, '2:1': 10 });
    expect(suggestions(split)).toEqual([]);
    const lethal = after([cmdr(1, 2, 0, 11, T), cmdr(1, 2, 1, 21, T)], game);
    expect(suggestions(lethal)).toEqual([
      expect.objectContaining({
        seat: 1,
        cause: 'commander',
        by: 2,
        conditions: [{ cause: 'commander', fromSeat: 2, commanderIdx: 1, value: 21 }],
      }),
    ]);
  });

  it('two lethal partners are listed in commander order', () => {
    const game = startedGame(2, 99, [[], PARTNERS]);
    const state = after([cmdr(1, 2, 1, 22, T), cmdr(1, 2, 0, 21, T)], game);
    const [ko] = suggestions(state) as KnockoutSuggestion[];
    expect(ko?.conditions.map((c) => (c.cause === 'commander' ? c.commanderIdx : -1))).toEqual([
      0, 1,
    ]);
  });

  it('20 + 20 from two different players is not lethal', () => {
    const state = after([cmdr(1, 2, 0, 20, T), cmdr(1, 3, 0, 20, T)], startedGame(3, 99));
    expect(suggestions(state)).toEqual([]);
  });

  it('commander damage is the most specific cause, then poison, then life', () => {
    const state = after([
      lifeDraft(1, -40),
      counterDraft(1, 'poison', 10, T),
      cmdr(1, 3, 0, 21, T),
      cmdr(1, 2, 0, 22, T),
    ]);
    const [ko] = suggestions(state) as KnockoutSuggestion[];
    expect(ko?.cause).toBe('commander');
    expect(ko?.by).toBe(2);
    expect(ko?.conditions.map((c) => c.cause)).toEqual([
      'commander',
      'commander',
      'poison',
      'life',
    ]);
    expect(ko?.signature).toBe('commander:2.0=22|commander:3.0=21|poison=10|life=-43');
    const poisoned = after([lifeDraft(2, -40), counterDraft(2, 'poison', 12, T)]);
    expect(suggestions(poisoned)[0]).toMatchObject({ cause: 'poison' });
  });

  it('lists every seat that reached a threshold, in seat order', () => {
    const state = after([lifeDraft(4, -40), lifeDraft(2, -41)]);
    expect(suggestions(state).map((s) => (s as KnockoutSuggestion).seat)).toEqual([2, 4]);
  });

  it('no suggestion for knocked-out seats', () => {
    const state = after([lifeDraft(2, -40), eliminateDraft(2, 'life', null, T)]);
    expect(suggestions(state)).toEqual([]);
  });

  it('nothing outside play', () => {
    const state = after([
      lifeDraft(2, -40),
      { type: 'game/ended', actor: T, payload: { reason: 'manual' } },
    ]);
    expect(suggestions(state)).toEqual([]);
  });

  it('exports the thresholds', () => {
    expect([LETHAL_COMMANDER_DAMAGE, LETHAL_POISON]).toEqual([21, 10]);
    expect(lethalConditions(seatOf(startedGame(2).state, 1))).toEqual([]);
  });
});

describe('last player standing', () => {
  it('suggests the end with the survivor as winner', () => {
    const state = after([
      eliminateDraft(1, 'life', null, T),
      eliminateDraft(2, 'concede', null, T),
      eliminateDraft(4, 'poison', null, T),
    ]);
    expect(suggestions(state)).toEqual([
      { kind: 'end', key: 'end', signature: 'alive:3', winner: 3 },
    ]);
  });

  it('not while two are left', () => {
    const state = after([eliminateDraft(1, 'life', null, T), eliminateDraft(2, 'life', null, T)]);
    expect(endSuggestion(state)).toBeNull();
  });

  it('nobody left: the end without a winner', () => {
    const state = after(
      [eliminateDraft(1, 'life', null, T), eliminateDraft(2, 'life', null, T)],
      startedGame(2),
    );
    expect(endSuggestion(state)).toEqual({
      kind: 'end',
      key: 'end',
      signature: 'alive:',
      winner: null,
    });
  });

  it('a one-player game only ends when that player is out', () => {
    expect(endSuggestion(startedGame(1).state)).toBeNull();
    expect(
      endSuggestion(after([eliminateDraft(1, 'life', null, T)], startedGame(1))),
    ).toMatchObject({
      winner: null,
    });
  });

  it('a revive takes the suggestion away', () => {
    const state = after([eliminateDraft(1, 'life', null, T), reviveDraft(1, T)], startedGame(2));
    expect(suggestions(state)).toEqual([]);
  });
});

describe('pending suggestions and "Not yet"', () => {
  it('the end waits until no knockout needs an answer', () => {
    // Two players left; both drop to 0. One is confirmed: the survivor is still at 0.
    let game = play([lifeDraft(1, -40), lifeDraft(2, -40)], startedGame(2));
    expect(pendingSuggestions(game.state, {}).map((s) => s.key)).toEqual(['ko:1', 'ko:2']);
    game = play([eliminateDraft(1, 'life', null, T)], game);
    expect(pendingSuggestions(game.state, {}).map((s) => s.key)).toEqual(['ko:2']);
    // "Not yet" for seat 2 (Platinum Angel): now the end is offered with seat 2 as winner.
    const dismissed = dismiss({}, suggestions(game.state)[0] as KnockoutSuggestion);
    expect(pendingSuggestions(game.state, dismissed)).toEqual([
      expect.objectContaining({ kind: 'end', winner: 2 }),
    ]);
  });

  it('"Not yet" lasts until the condition changes again', () => {
    let game = play([lifeDraft(1, -42)], startedGame(3));
    let dismissals = dismiss({}, suggestions(game.state)[0] as KnockoutSuggestion);
    expect(dismissals).toEqual({ 'ko:1': 'life=-2' });
    expect(pendingSuggestions(game.state, dismissals)).toEqual([]);
    // Another seat's change does not bring it back.
    game = play([lifeDraft(2, -1)], game);
    expect(pruneDismissals(game.state, dismissals)).toBe(dismissals);
    // Seat 1 changing does: the dismissal is dropped.
    game = play([lifeDraft(1, -1)], game);
    dismissals = pruneDismissals(game.state, dismissals);
    expect(dismissals).toEqual({});
    expect(pendingSuggestions(game.state, dismissals).map((s) => s.key)).toEqual(['ko:1']);
  });

  it('going back above 0 and down to the same value asks again', () => {
    let game = play([lifeDraft(1, -42)], startedGame(2));
    let dismissals = dismiss({}, suggestions(game.state)[0] as KnockoutSuggestion);
    game = play([lifeDraft(1, 5)], game);
    dismissals = pruneDismissals(game.state, dismissals);
    expect(dismissals).toEqual({});
    game = play([lifeDraft(1, -5)], game);
    expect(pendingSuggestions(game.state, dismissals)).toHaveLength(1);
  });

  it('a new lethal condition on a dismissed seat asks again', () => {
    let game = play([lifeDraft(1, -40)], startedGame(2, 40));
    const dismissals = dismiss({}, suggestions(game.state)[0] as KnockoutSuggestion);
    game = play([counterDraft(1, 'poison', 10, T)], game);
    expect(pruneDismissals(game.state, dismissals)).toEqual({});
  });

  it('dismissNew dismisses only suggestions that appeared', () => {
    const before = play([lifeDraft(2, -40)], startedGame(3));
    const next = play([lifeDraft(1, -40)], before);
    expect(dismissNew(before.state, next.state, {})).toEqual({ 'ko:1': 'life=0' });
    expect(dismissNew(next.state, next.state, {})).toEqual({});
  });
});

describe('confirmDraft', () => {
  it('turns a knockout into player/eliminated with cause and attacker', () => {
    const state = after([cmdr(1, 3, 0, 21, T)]);
    expect(confirmDraft(suggestions(state)[0] as KnockoutSuggestion, T)).toEqual({
      type: 'player/eliminated',
      actor: T,
      payload: { seat: 1, cause: 'commander', by: 3 },
    });
    const life = after([lifeDraft(2, -40)]);
    expect(confirmDraft(suggestions(life)[0] as KnockoutSuggestion, 2).payload).toEqual({
      seat: 2,
      cause: 'life',
    });
  });

  it('turns the end into game/ended (last standing)', () => {
    expect(confirmDraft({ kind: 'end', key: 'end', signature: '', winner: 3 }, T)).toEqual({
      type: 'game/ended',
      actor: T,
      payload: { reason: 'lastStanding', winner: 3 },
    });
    expect(
      confirmDraft({ kind: 'end', key: 'end', signature: '', winner: null }, T).payload,
    ).toEqual({
      reason: 'lastStanding',
    });
  });

  it('confirming every suggestion in turn ends the game with the right winner', () => {
    let game = play(
      [lifeDraft(1, -40), counterDraft(2, 'poison', 10, T), cmdr(4, 3, 0, 21, T)],
      startedGame(4),
    );
    for (let s = pendingSuggestions(game.state, {})[0]; s !== undefined;) {
      game = play([confirmDraft(s, T)], game);
      s = pendingSuggestions(game.state, {})[0];
    }
    expect(game.state.phase).toBe('ended');
    expect(game.state.result).toEqual({ reason: 'lastStanding', winner: 3 });
    expect(seatOf(game.state, 4).out).toMatchObject({ cause: 'commander', by: 3 });
  });
});
