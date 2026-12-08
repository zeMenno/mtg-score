import { describe, expect, it } from 'vitest';
import { newSeat, type SeatState } from '../game/state';
import { dangerLevel } from './danger';

const seat = (change: Partial<SeatState>, life = 40): SeatState => ({
  ...newSeat(1, life),
  ...change,
});

describe('dangerLevel', () => {
  it.each([
    [{ life: 11 }, 'normal'],
    [{ life: 10 }, 'warning'],
    [{ life: 6 }, 'warning'],
    [{ life: 5 }, 'critical'],
    [{ life: -3 }, 'critical'],
    [{ commanderDamage: { '2:0': 14 } }, 'normal'],
    [{ commanderDamage: { '2:0': 15 } }, 'warning'],
    [{ commanderDamage: { '2:0': 10, '3:0': 18 } }, 'critical'],
    [{ counters: { poison: 6 } }, 'normal'],
    [{ counters: { poison: 7 } }, 'warning'],
    [{ counters: { poison: 9 } }, 'critical'],
  ] as const)('%o at 40 → %s', (change, level) => {
    expect(dangerLevel(seat({ life: 40, ...change }), 40)).toBe(level);
  });

  it('is relative to the starting life', () => {
    expect(dangerLevel(seat({ life: 5 }, 20), 20)).toBe('warning');
    expect(dangerLevel(seat({ life: 2 }, 20), 20)).toBe('critical');
  });

  it('a knocked-out seat is not in danger any more', () => {
    expect(
      dangerLevel(seat({ life: 0, out: { cause: 'life', by: null, seq: 9, at: 0 } }), 40),
    ).toBe('normal');
  });
});
