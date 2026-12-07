import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { replay } from './replay';
import {
  DEFAULT_SEAT_COUNT,
  DEFAULT_STARTING_LIFE,
  STARTING_LIFE_PRESETS,
  assignColor,
  cleanCommanders,
  cleanName,
  commandersFromForm,
  defaultColors,
  isValidSetup,
  parseStartingLife,
  setupDrafts,
} from './setup';
import { play, setupFor } from './testkit';
import { MAX_COMMANDER_NAME_LENGTH, MAX_NAME_LENGTH, SEAT_COLOR_IDS } from './types';

describe('parseStartingLife', () => {
  it.each([
    ['40', 40],
    [' 25 ', 25],
    ['1', 1],
    ['999', 999],
    ['+7', 7],
    ['007', 7],
  ])('accepts %j', (input, value) => {
    expect(parseStartingLife(input)).toEqual({ ok: true, value });
  });

  it.each([
    ['', 'empty'],
    ['   ', 'empty'],
    ['abc', 'notNumber'],
    ['2.5', 'notNumber'],
    ['1e3', 'notNumber'],
    ['4 0', 'notNumber'],
    ['0', 'tooLow'],
    ['-5', 'tooLow'],
    ['1000', 'tooHigh'],
    ['99999999999999999999', 'tooHigh'],
  ])('rejects %j as %s', (input, error) => {
    expect(parseStartingLife(input)).toEqual({ ok: false, error });
  });

  it('accepts exactly the integers 1–999', () => {
    fc.assert(
      fc.property(fc.integer({ min: -2000, max: 2000 }), (n) => {
        expect(parseStartingLife(String(n)).ok).toBe(n >= 1 && n <= 999);
      }),
    );
  });
});

describe('setup helpers', () => {
  it('has the Commander defaults', () => {
    expect(STARTING_LIFE_PRESETS).toEqual([20, 30, 40]);
    expect(DEFAULT_STARTING_LIFE).toBe(40);
    expect(DEFAULT_SEAT_COUNT).toBe(4);
  });

  it('cleanName trims and cuts to the maximum length', () => {
    expect(cleanName('  Anna  ')).toBe('Anna');
    expect(cleanName('x'.repeat(40))).toHaveLength(MAX_NAME_LENGTH);
    expect(cleanName(`${'a'.repeat(MAX_NAME_LENGTH - 1)} b`)).toBe('a'.repeat(MAX_NAME_LENGTH - 1));
  });

  it('defaultColors gives the first n colours', () => {
    expect(defaultColors(3)).toEqual(['red', 'sky', 'yellow']);
    expect(defaultColors(0)).toEqual([]);
    expect(defaultColors(-1)).toEqual([]);
    expect(defaultColors(12)).toEqual([...SEAT_COLOR_IDS]);
  });

  it('assignColor swaps with the seat that had the colour', () => {
    expect(assignColor(['red', 'sky', 'yellow'], 0, 'yellow')).toEqual(['yellow', 'sky', 'red']);
    expect(assignColor(['red', 'sky'], 1, 'green')).toEqual(['red', 'green']);
    expect(assignColor(['red', 'sky'], 1, 'sky')).toEqual(['red', 'sky']);
    expect(assignColor(['red'], 3, 'sky')).toEqual(['red']);
  });

  it('assignColor keeps colours unique', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 8 }),
        fc.array(fc.tuple(fc.nat(), fc.constantFrom(...SEAT_COLOR_IDS)), { maxLength: 30 }),
        (count, moves) => {
          let colors = defaultColors(count);
          for (const [seat, color] of moves) colors = assignColor(colors, seat % count, color);
          expect(new Set(colors).size).toBe(count);
        },
      ),
    );
  });

  it('isValidSetup checks life and seat count', () => {
    expect(isValidSetup(setupFor(4))).toBe(true);
    expect(isValidSetup(setupFor(0))).toBe(false);
    expect(isValidSetup(setupFor(9))).toBe(false);
    expect(isValidSetup(setupFor(2, 0))).toBe(false);
    expect(isValidSetup(setupFor(2, 1000))).toBe(false);
    expect(isValidSetup(setupFor(2, 2.5))).toBe(false);
  });

  it('setupDrafts creates, configures every seat and starts', () => {
    const drafts = setupDrafts({
      startingLife: 30,
      seats: [
        { name: ' Anna ', color: 'sky', rosterId: 'r1' },
        { name: '', color: 'red' },
      ],
    });
    expect(drafts.map((d) => d.type)).toEqual([
      'game/created',
      'seat/configured',
      'seat/configured',
      'game/started',
    ]);
    const state = replay(play(drafts).events);
    expect(state.phase).toBe('playing');
    expect(state.seats.map((s) => [s.name, s.color, s.rosterId, s.life])).toEqual([
      ['Anna', 'sky', 'r1', 30],
      ['', 'red', null, 30],
    ]);
  });
});

describe('commanders in setup', () => {
  it('cleanCommanders trims, cuts and keeps at most two', () => {
    expect(
      cleanCommanders([
        { name: '  Krenko ', scryfallId: 'abc' },
        { name: 'x'.repeat(MAX_COMMANDER_NAME_LENGTH + 5) },
        { name: 'third' },
      ]),
    ).toEqual([
      { name: 'Krenko', scryfallId: 'abc' },
      { name: 'x'.repeat(MAX_COMMANDER_NAME_LENGTH) },
    ]);
  });

  it.each([
    [['Krenko'], false, [{ name: 'Krenko' }]],
    [[' '], false, []],
    [[], false, []],
    [['Thrasios', 'Tymna'], false, [{ name: 'Thrasios' }]],
    [['Thrasios', 'Tymna'], true, [{ name: 'Thrasios' }, { name: 'Tymna' }]],
    [['Thrasios'], true, [{ name: 'Thrasios' }, { name: '' }]],
    [['', ''], true, [{ name: '' }, { name: '' }]],
    [[], true, [{ name: '' }, { name: '' }]],
  ])('commandersFromForm(%j, partner %s)', (names, partner, expected) => {
    expect(commandersFromForm(names, partner)).toEqual(expected);
  });

  it('setupDrafts passes commanders on, and leaves them out when there are none', () => {
    const drafts = setupDrafts({
      startingLife: 40,
      seats: [
        { name: 'A', color: 'red', commanders: [{ name: ' Krenko ' }] },
        { name: 'B', color: 'sky', commanders: [] },
        { name: 'C', color: 'green', commanders: [{ name: 'Thrasios' }, { name: 'Tymna' }] },
      ],
    });
    expect(drafts[1]?.payload).toEqual({
      seat: 1,
      name: 'A',
      color: 'red',
      commanders: [{ name: 'Krenko' }],
    });
    expect(drafts[2]?.payload).toEqual({ seat: 2, name: 'B', color: 'sky' });
    const { state } = play(drafts);
    expect(state.seats.map((s) => s.commanders.map((c) => c.name))).toEqual([
      ['Krenko'],
      [],
      ['Thrasios', 'Tymna'],
    ]);
  });
});
