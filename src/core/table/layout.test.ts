import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LAYOUT_OPTIONS,
  angleFromPointer,
  facingEdge,
  footprint,
  isSeatPlacement,
  moveSeat,
  normalizeAngle,
  placementBox,
  presetLayout,
  rectsOverlap,
  resolveLayout,
  rotateSeat,
  type Edge,
  type SeatPlacement,
} from './layout';

const PHONE = [412, 839] as const;
const DESKTOP = [1280, 740] as const;

function edgesOf(count: number, [w, h]: readonly [number, number]): Edge[] {
  return presetLayout(count, w, h).seats.map((s) => facingEdge(s.rotation));
}

describe('angles', () => {
  it.each([
    [0, 0],
    [360, 0],
    [-90, 270],
    [450, 90],
    [-720, 0],
    [12.5, 12.5],
  ])('normalizeAngle(%s) = %s', (input, output) => {
    expect(normalizeAngle(input)).toBe(output);
  });

  it.each([
    [0, 'bottom'],
    [44, 'bottom'],
    [46, 'left'],
    [90, 'left'],
    [180, 'top'],
    [270, 'right'],
    [-90, 'right'],
    [316, 'bottom'],
  ] as const)('facingEdge(%s) = %s', (rotation, edge) => {
    expect(facingEdge(rotation)).toBe(edge);
  });

  it.each([
    [0, -10, 0],
    [10, 0, 90],
    [0, 10, 180],
    [-10, 0, 270],
    [10, -10, 45],
    [0, 0, 0],
  ])('angleFromPointer(%s, %s) = %s', (dx, dy, deg) => {
    expect(angleFromPointer(dx, dy)).toBe(deg);
  });
});

describe('preset layouts', () => {
  it('1 seat fills the board below the toolbar strip', () => {
    const layout = presetLayout(1, 400, 800);
    expect(layout.seats).toHaveLength(1);
    expect(layout.seats[0]?.rotation).toBe(0);
    expect(layout.toolbar).toEqual({ cx: 0.5, cy: 28 / 800, vertical: false });
    // 0 seats falls back to the single-seat layout.
    expect(presetLayout(0, 400, 800).seats).toHaveLength(1);
  });

  it('2 seats face each other across the short ends', () => {
    expect(edgesOf(2, PHONE)).toEqual(['bottom', 'top']);
    expect(edgesOf(2, DESKTOP)).toEqual(['left', 'right']);
    expect(presetLayout(2, ...PHONE).toolbar.vertical).toBe(false);
    expect(presetLayout(2, ...DESKTOP).toolbar.vertical).toBe(true);
  });

  it('landscape: players along the top and bottom, clockwise from the bottom-left', () => {
    expect(edgesOf(4, DESKTOP)).toEqual(['bottom', 'top', 'top', 'bottom']);
    const seats = presetLayout(4, ...DESKTOP).seats;
    expect(seats.map((s) => [s.cx < 0.5 ? 'L' : 'R', s.cy < 0.5 ? 'T' : 'B'])).toEqual([
      ['L', 'B'],
      ['L', 'T'],
      ['R', 'T'],
      ['R', 'B'],
    ]);
    expect(presetLayout(4, ...DESKTOP).toolbar).toEqual({ cx: 0.5, cy: 0.5, vertical: false });
  });

  it('portrait: players along the left and right, clockwise from the bottom', () => {
    expect(edgesOf(4, PHONE)).toEqual(['right', 'left', 'left', 'right']);
    const seats = presetLayout(4, ...PHONE).seats;
    expect(seats.map((s) => [s.cx < 0.5 ? 'L' : 'R', s.cy < 0.5 ? 'T' : 'B'])).toEqual([
      ['R', 'B'],
      ['L', 'B'],
      ['L', 'T'],
      ['R', 'T'],
    ]);
    expect(presetLayout(4, ...PHONE).toolbar.vertical).toBe(true);
  });

  it.each([3, 5, 6, 7, 8])('%s seats: row counts', (count) => {
    const edges = edgesOf(count, DESKTOP);
    const top = edges.filter((e) => e === 'top').length;
    expect(edges).toHaveLength(count);
    expect(top).toBe(Math.floor(count / 2));
    expect(count - top).toBe(Math.ceil(count / 2));
  });

  it('every seat faces the edge it sits at', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 8 }),
        fc.integer({ min: 280, max: 2600 }),
        fc.integer({ min: 280, max: 2600 }),
        (count, w, h) => {
          for (const seat of presetLayout(count, w, h).seats) {
            const edge = facingEdge(seat.rotation);
            if (edge === 'bottom') expect(seat.cy).toBeGreaterThan(0.5);
            if (edge === 'top') expect(seat.cy).toBeLessThan(0.5);
            if (edge === 'left') expect(seat.cx).toBeLessThan(0.5);
            if (edge === 'right') expect(seat.cx).toBeGreaterThan(0.5);
          }
        },
      ),
    );
  });

  it('seats never overlap, stay on the board and leave the toolbar gutter free', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 8 }),
        fc.integer({ min: 280, max: 2600 }),
        fc.integer({ min: 280, max: 2600 }),
        (count, w, h) => {
          const layout = presetLayout(count, w, h);
          const rects = layout.seats.map((s) => footprint(s, w, h));
          expect(new Set(layout.seats.map((s) => s.seat)).size).toBe(count);
          const toolbar = {
            left: layout.toolbar.cx * w - 20,
            top: layout.toolbar.cy * h - 20,
            width: 40,
            height: 40,
          };
          rects.forEach((r, i) => {
            expect(r.width).toBeGreaterThan(0);
            expect(r.left).toBeGreaterThanOrEqual(-0.01);
            expect(r.top).toBeGreaterThanOrEqual(-0.01);
            expect(r.left + r.width).toBeLessThanOrEqual(w + 0.01);
            expect(r.top + r.height).toBeLessThanOrEqual(h + 0.01);
            expect(rectsOverlap(r, toolbar)).toBe(false);
            rects.slice(i + 1).forEach((other) => expect(rectsOverlap(r, other)).toBe(false));
          });
        },
      ),
    );
  });

  it('uses the gap and gutter options', () => {
    const tight = presetLayout(2, 1000, 500, { gap: 0, gutter: 0 });
    const rounded = tight.seats.map((s) =>
      Object.values(footprint(s, 1000, 500)).map((v) => Math.round(v) + 0),
    );
    expect(rounded).toEqual([
      [0, 0, 500, 500],
      [500, 0, 500, 500],
    ]);
    expect(DEFAULT_LAYOUT_OPTIONS.gutter).toBeGreaterThanOrEqual(44);
  });
});

describe('geometry helpers', () => {
  const p: SeatPlacement = { seat: 1, cx: 0.5, cy: 0.25, w: 0.5, h: 0.25, rotation: 90 };

  it('placementBox is the unrotated box around the centre', () => {
    expect(placementBox(p, 800, 400)).toEqual({ left: 300, top: 50, width: 200, height: 100 });
  });

  it('footprint swaps width and height at 90°', () => {
    expect(footprint(p, 800, 400)).toEqual({
      left: 350,
      top: 0,
      width: expect.closeTo(100, 6) as number,
      height: expect.closeTo(200, 6) as number,
    });
  });

  it('rectsOverlap ignores touching edges', () => {
    const a = { left: 0, top: 0, width: 10, height: 10 };
    expect(rectsOverlap(a, { left: 10, top: 0, width: 10, height: 10 })).toBe(false);
    expect(rectsOverlap(a, { left: 5, top: 5, width: 10, height: 10 })).toBe(true);
    expect(rectsOverlap(a, { left: 5, top: 10, width: 10, height: 10 })).toBe(false);
  });

  it('moveSeat converts px to fractions and keeps the centre on the board', () => {
    expect(moveSeat(p, 80, -40, 800, 400)).toMatchObject({ cx: 0.6, cy: 0.15 });
    expect(moveSeat(p, -2000, 2000, 800, 400)).toMatchObject({ cx: 0, cy: 1 });
  });

  it('rotateSeat normalises', () => {
    expect(rotateSeat(p, -45).rotation).toBe(315);
  });

  it('isSeatPlacement validates stored data', () => {
    expect(isSeatPlacement(p)).toBe(true);
    expect(isSeatPlacement(null)).toBe(false);
    expect(isSeatPlacement('x')).toBe(false);
    expect(isSeatPlacement({ ...p, seat: 1.5 })).toBe(false);
    expect(isSeatPlacement({ ...p, cx: Number.NaN })).toBe(false);
    expect(isSeatPlacement({ ...p, cy: '1' })).toBe(false);
    expect(isSeatPlacement({ ...p, w: 0 })).toBe(false);
    expect(isSeatPlacement({ ...p, h: -1 })).toBe(false);
    expect(isSeatPlacement({ ...p, rotation: Infinity })).toBe(false);
  });

  it('resolveLayout uses a saved arrangement only when it covers the seats', () => {
    const preset = presetLayout(2, 800, 400);
    const custom = preset.seats.map((s) => ({ ...s, rotation: 33 }));
    expect(resolveLayout([1, 2], null, 800, 400)).toEqual(preset);
    expect(resolveLayout([1, 2], custom, 800, 400).seats).toEqual(custom);
    expect(resolveLayout([1, 2], custom.slice(0, 1), 800, 400)).toEqual(preset);
    expect(
      resolveLayout([1, 2], [custom[0] as SeatPlacement, custom[0] as SeatPlacement], 800, 400),
    ).toEqual(preset);
  });
});
