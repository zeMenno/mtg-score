import { describe, expect, it } from 'vitest';
import { newSeat, type SeatState } from '../game/state';
import {
  DEFAULT_THRESHOLDS,
  HEARTBEAT,
  dangerLevel,
  dangerSources,
  heartbeatMs,
  normalizeThresholds,
  severity,
} from './danger';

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

describe('dangerLevel options', () => {
  it('lethal pending wins over every threshold, but not for a knocked-out seat', () => {
    expect(dangerLevel(seat({ life: 40 }), 40, { lethal: true })).toBe('lethal');
    expect(
      dangerLevel(seat({ out: { cause: 'life', by: null, seq: 9, at: 0 } }), 40, { lethal: true }),
    ).toBe('normal');
  });

  it('uses custom thresholds', () => {
    const thresholds = normalizeThresholds({
      warning: { lifeShare: 0.5, commander: 10, poison: 3 },
      critical: { lifeShare: 0.3, commander: 12, poison: 5 },
    });
    expect(dangerLevel(seat({ life: 20 }), 40, { thresholds })).toBe('warning');
    expect(dangerLevel(seat({ life: 12 }), 40, { thresholds })).toBe('critical');
    expect(dangerLevel(seat({ counters: { poison: 3 } }), 40, { thresholds })).toBe('warning');
  });
});

describe('dangerSources', () => {
  it('lists what reaches the warning level', () => {
    expect(dangerSources(seat({}), 40)).toEqual([]);
    expect(
      dangerSources(
        seat({ life: 9, counters: { poison: 7 }, commanderDamage: { '2:0': 15, '3:0': 4 } }),
        40,
      ),
    ).toEqual(['life', 'poison', '2:0']);
    expect(
      dangerSources(seat({ life: 1, out: { cause: 'life', by: null, seq: 1, at: 0 } }), 40),
    ).toEqual([]);
  });
});

describe('heartbeat', () => {
  it('none when normal, slow at warning, speeds up through critical, fastest when lethal', () => {
    expect(heartbeatMs(seat({}), 40)).toBeNull();
    expect(heartbeatMs(seat({ life: 8 }), 40)).toBe(HEARTBEAT.warning);
    expect(heartbeatMs(seat({ life: 5 }), 40)).toBe(HEARTBEAT.criticalSlow);
    const at3 = heartbeatMs(seat({ life: 3 }), 40) ?? 0;
    const at1 = heartbeatMs(seat({ life: 1 }), 40) ?? 0;
    expect(at3).toBeLessThan(HEARTBEAT.criticalSlow);
    expect(at1).toBeLessThan(at3);
    expect(heartbeatMs(seat({ life: 0 }), 40)).toBe(HEARTBEAT.criticalFast);
    expect(heartbeatMs(seat({ life: 40 }), 40, { lethal: true })).toBe(HEARTBEAT.criticalFast);
  });

  it('severity follows the closest of life, commander damage and poison', () => {
    expect(severity(seat({ commanderDamage: { '2:0': 18 } }), 40)).toBe(0);
    expect(severity(seat({ commanderDamage: { '2:0': 21 } }), 40)).toBe(1);
    expect(severity(seat({ counters: { poison: 10 } }), 40)).toBe(1);
    expect(severity(seat({ life: 40, counters: { poison: 9 } }), 40)).toBe(0);
    // A starting life so small that the critical life threshold is 0.
    expect(severity(seat({ life: 1 }, 1), 0)).toBe(0);
    // Thresholds at lethal itself do not divide by zero.
    const atLethal = normalizeThresholds({
      warning: { commander: 21, poison: 10 },
      critical: { commander: 21, poison: 10 },
    });
    expect(severity(seat({ commanderDamage: { '2:0': 21 } }), 40, atLethal)).toBe(0);
  });
});

describe('normalizeThresholds', () => {
  it('defaults for anything that is not an object', () => {
    expect(normalizeThresholds(null)).toEqual(DEFAULT_THRESHOLDS);
    expect(normalizeThresholds('x')).toEqual(DEFAULT_THRESHOLDS);
    expect(normalizeThresholds({ warning: 3 })).toEqual(DEFAULT_THRESHOLDS);
  });

  it('clamps, rounds counts, ignores invalid numbers', () => {
    const t = normalizeThresholds({
      warning: { lifeShare: 5, commander: 99.4, poison: Number.NaN },
      critical: { lifeShare: -1, commander: 0, poison: '3' },
    });
    expect(t.warning).toEqual({ lifeShare: 1, commander: 21, poison: 7 });
    // Critical is never looser than warning.
    expect(t.critical).toEqual({ lifeShare: 0.01, commander: 21, poison: 9 });
  });

  it('keeps a valid custom setting as it is', () => {
    const custom = {
      warning: { lifeShare: 0.4, commander: 12, poison: 5 },
      critical: { lifeShare: 0.2, commander: 16, poison: 8 },
    };
    expect(normalizeThresholds(custom)).toEqual(custom);
  });
});
