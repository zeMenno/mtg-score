import { describe, expect, it } from 'vitest';
import type { Moment, Played } from './moments';
import { DURATION_MS, nextEnd, schedule, shakePx, vibration } from './schedule';

let ids = 0;
function p(m: Moment): Played {
  ids += 1;
  return { ...m, id: `m${String(ids)}`, eventId: `e${String(ids)}`, seq: ids, at: 0 };
}

describe('schedule', () => {
  it('starts moments now and drops finished ones', () => {
    const life = p({ kind: 'life', seat: 1, delta: -3 });
    const list = schedule([], [life], 100);
    expect(list).toEqual([{ ...life, start: 100, end: 100 + DURATION_MS.life }]);
    expect(schedule(list, [], 100 + DURATION_MS.life)).toEqual([]);
  });

  it('never plays the same moment twice', () => {
    const life = p({ kind: 'life', seat: 1, delta: -3 });
    const once = schedule([], [life], 0);
    expect(schedule(once, [life], 10)).toEqual(once);
  });

  it("a seat's newer life moment restarts instead of stacking; other seats are untouched", () => {
    const a = p({ kind: 'life', seat: 1, delta: -3 });
    const b = p({ kind: 'life', seat: 2, delta: -1 });
    const c = p({ kind: 'life', seat: 1, delta: -4 });
    const list = schedule(schedule([], [a, b], 0), [c], 50);
    expect(list.map((x) => x.id)).toEqual([b.id, c.id]);
    expect(list[1]?.start).toBe(50);
  });

  it('a revive cancels the running defeat of that seat, and the other way round', () => {
    const ko = p({ kind: 'defeat', seat: 2, cause: 'life', by: null });
    const other = p({ kind: 'defeat', seat: 3, cause: 'poison', by: null });
    const back = p({ kind: 'revive', seat: 2, cause: 'life' });
    const list = schedule(schedule([], [ko, other], 0), [back], 300);
    expect(list.map((x) => x.id)).toEqual([other.id, back.id]);
    const again = p({ kind: 'defeat', seat: 2, cause: 'life', by: null });
    expect(schedule(list, [again], 400).map((x) => x.id)).toEqual([other.id, again.id]);
  });

  it('the victory waits for the defeats to finish', () => {
    const ko = p({ kind: 'defeat', seat: 2, cause: 'commander', by: 1 });
    const win = p({ kind: 'victory', winner: 1, turn: 9 });
    const list = schedule([], [ko, win], 1000);
    const victory = list.find((x) => x.kind === 'victory');
    expect(victory?.start).toBe(1000 + DURATION_MS.defeat);
    expect(victory?.end).toBe(1000 + DURATION_MS.defeat + DURATION_MS.victory);
    // Without a defeat it starts at once.
    expect(schedule([], [p({ kind: 'victory', winner: null, turn: 3 })], 5)[0]?.start).toBe(5);
  });

  it('nextEnd is the earliest end', () => {
    expect(nextEnd([])).toBeNull();
    const list = schedule(
      [],
      [
        p({ kind: 'turn', from: 1, to: 2, turn: 2, extra: false, back: false }),
        p({ kind: 'life', seat: 1, delta: 1 }),
      ],
      0,
    );
    expect(nextEnd(list)).toBe(Math.min(DURATION_MS.turn, DURATION_MS.life));
  });
});

describe('shakePx', () => {
  it('no shake for healing or nothing, scaled with the damage, capped at 20', () => {
    expect(shakePx(5)).toBe(0);
    expect(shakePx(0)).toBe(0);
    expect(shakePx(-1)).toBe(3);
    expect(shakePx(-10)).toBe(8);
    expect(shakePx(-20)).toBe(14);
    expect(shakePx(-99)).toBe(14);
  });
});

describe('vibration', () => {
  const own = 2;
  it('only for moments on the own seat', () => {
    expect(
      vibration({ kind: 'commander', seat: 2, from: 1, commanderIdx: 0, amount: 5 }, own),
    ).toEqual([60, 40, 120]);
    expect(
      vibration({ kind: 'commander', seat: 3, from: 1, commanderIdx: 0, amount: 5 }, own),
    ).toBeNull();
    expect(vibration({ kind: 'life', seat: 2, delta: -5 }, own)).toEqual([60]);
    expect(vibration({ kind: 'life', seat: 2, delta: -50 }, own)).toEqual([200]);
    expect(vibration({ kind: 'life', seat: 2, delta: 5 }, own)).toBeNull();
    expect(vibration({ kind: 'life', seat: 3, delta: -5 }, own)).toBeNull();
    expect(vibration({ kind: 'defeat', seat: 2, cause: 'life', by: null }, own)).toHaveLength(5);
    expect(vibration({ kind: 'defeat', seat: 1, cause: 'life', by: null }, own)).toBeNull();
    expect(
      vibration({ kind: 'turn', from: 1, to: 2, turn: 2, extra: false, back: false }, own),
    ).toEqual([40, 60, 40]);
    expect(
      vibration({ kind: 'turn', from: 3, to: 2, turn: 2, extra: false, back: true }, own),
    ).toBeNull();
    expect(
      vibration({ kind: 'turn', from: 2, to: 3, turn: 2, extra: false, back: false }, own),
    ).toBeNull();
    expect(vibration({ kind: 'victory', winner: 2, turn: 4 }, own)).toBeNull();
  });

  it('never without an own seat (shared tablet, TV)', () => {
    expect(vibration({ kind: 'life', seat: 2, delta: -5 }, null)).toBeNull();
  });
});
