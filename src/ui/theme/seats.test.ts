import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { VISION, deltaE2000, simulatedLab } from '../../../test/helpers/cvd';
import { contrastRatio } from './color';
import { MAX_SEATS as CORE_MAX_SEATS, SEAT_COLOR_IDS } from '../../core/game/types';
import { MAX_SEATS, SEAT_COLORS, seatColorVar } from './seats';

// Read from disk: Vitest stubs CSS imports (even ?raw) by default.
const tokensCss = readFileSync(resolve(process.cwd(), 'src/ui/theme/tokens.css'), 'utf8');

/** Reads `--name: value;` declarations inside the first block matching `selector {`. */
function cssVars(selector: string): Record<string, string> {
  const start = tokensCss.indexOf(`${selector} {`);
  const block = tokensCss.slice(start, tokensCss.indexOf('}', start));
  return Object.fromEntries(
    [...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m): [string, string] => [
      m[1] as string,
      (m[2] as string).trim(),
    ]),
  );
}

// `static`: Tailwind emits every token, even ones only used from JS (seat colours).
const theme = cssVars('@theme static');
const oled = { ...theme, ...cssVars(":root[data-theme='oled']") };

describe('seat colours', () => {
  it('has 8 seats with unique ids, colours and shapes', () => {
    expect(MAX_SEATS).toBe(8);
    expect(SEAT_COLORS.map((s) => s.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    for (const key of ['id', 'hex', 'shape'] as const) {
      expect(new Set(SEAT_COLORS.map((s) => s[key])).size).toBe(8);
    }
  });

  it('matches the --color-seat-* tokens in tokens.css', () => {
    for (const seat of SEAT_COLORS) {
      expect(theme[`color-seat-${seat.index}`]?.toLowerCase()).toBe(seat.hex.toLowerCase());
    }
  });

  it.each(Object.keys(VISION) as (keyof typeof VISION)[])(
    'stays distinguishable with %s (CIEDE2000 ≥ 12 for every pair)',
    (vision) => {
      const labs = SEAT_COLORS.map((s) => simulatedLab(s.hex, VISION[vision]));
      let min = Infinity;
      for (let i = 0; i < labs.length; i++) {
        for (let j = i + 1; j < labs.length; j++) {
          min = Math.min(min, deltaE2000(labs[i] as never, labs[j] as never));
        }
      }
      expect(min).toBeGreaterThanOrEqual(12);
    },
  );

  it.each([
    ['dark', theme],
    ['oled', oled],
  ])(
    '%s: ≥ 4.5:1 on canvas/surface (usable as text), ≥ 3:1 on raised (WCAG non-text)',
    (_, vars) => {
      for (const seat of SEAT_COLORS) {
        for (const bg of ['color-canvas', 'color-surface']) {
          expect(contrastRatio(seat.hex, vars[bg] as string)).toBeGreaterThanOrEqual(4.5);
        }
        expect(contrastRatio(seat.hex, vars['color-raised'] as string)).toBeGreaterThanOrEqual(3);
      }
    },
  );

  it('exposes CSS variables per seat', () => {
    expect(seatColorVar(3)).toBe('var(--color-seat-3)');
  });
});

describe('theme tokens', () => {
  it.each([
    ['dark', theme],
    ['oled', oled],
  ])('%s: text meets WCAG AA on every surface', (_, vars) => {
    for (const bg of ['color-canvas', 'color-surface', 'color-raised']) {
      expect(contrastRatio(vars['color-ink'] as string, vars[bg] as string)).toBeGreaterThanOrEqual(
        7,
      );
      expect(
        contrastRatio(vars['color-ink-muted'] as string, vars[bg] as string),
      ).toBeGreaterThanOrEqual(4.5);
      for (const status of ['color-danger', 'color-warning', 'color-success', 'color-accent']) {
        expect(contrastRatio(vars[status] as string, vars[bg] as string)).toBeGreaterThanOrEqual(
          4.5,
        );
      }
    }
  });

  it('accent buttons have readable text', () => {
    expect(
      contrastRatio(theme['color-accent'] as string, theme['color-accent-ink'] as string),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('OLED canvas is true black', () => {
    expect(oled['color-canvas']).toBe('#000000');
  });

  it('defines a tap target of at least 44px', () => {
    expect(theme['spacing-tap']).toBe('2.75rem');
  });
});

describe('seat colours and the core model', () => {
  it('use the same ids, in the same order, as the persisted SeatColorId', () => {
    expect(SEAT_COLORS.map((c) => c.id)).toEqual([...SEAT_COLOR_IDS]);
    expect(MAX_SEATS).toBe(CORE_MAX_SEATS);
  });
});
