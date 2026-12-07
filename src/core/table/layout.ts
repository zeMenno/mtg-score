/**
 * Seat placement on the shared-tablet board.
 *
 * A placement is resolution independent: the seat's centre as a fraction of the board width and
 * height, its own (unrotated) box in "board units" (fractions of min(width, height)) and a
 * clockwise rotation in degrees. The same shape is used for the presets and for arrangements made
 * in the table editor, so one renderer draws both.
 *
 * Presets put players along the long sides of the screen, facing their own edge, numbered
 * clockwise from the bottom (left on landscape screens) so P3 turn order follows the table.
 */
import type { SeatId } from '../game/types';

export type SeatPlacement = {
  seat: SeatId;
  /** Centre, as a fraction (0–1) of the board width / height. */
  cx: number;
  cy: number;
  /** The seat's own box before rotation, in fractions of min(board width, board height). */
  w: number;
  h: number;
  /** Degrees clockwise; 0 = the player sits at the bottom edge. */
  rotation: number;
};

export type Edge = 'bottom' | 'left' | 'top' | 'right';

/** Where the board toolbar (undo, history, menu) goes: in the gutter between the rows. */
export type ToolbarPlacement = { cx: number; cy: number; vertical: boolean };

export type BoardLayout = { seats: SeatPlacement[]; toolbar: ToolbarPlacement };

export type LayoutOptions = {
  /** Space between seats and around the edge, px. */
  gap: number;
  /** Width of the toolbar gutter, px (≥ 44 px tap targets plus padding). */
  gutter: number;
};

export const DEFAULT_LAYOUT_OPTIONS: LayoutOptions = { gap: 6, gutter: 56 };

/** Seats per row (top, bottom) for 3–8 players; 1 and 2 have their own shapes. */
const ROWS: Readonly<Record<number, readonly [top: number, bottom: number]>> = {
  3: [1, 2],
  4: [2, 2],
  5: [2, 3],
  6: [3, 3],
  7: [3, 4],
  8: [4, 4],
};

/** Normalises degrees to [0, 360). */
export function normalizeAngle(degrees: number): number {
  const a = degrees % 360;
  const positive = a < 0 ? a + 360 : a;
  return positive === 0 ? 0 : positive;
}

/** The board edge a seat with this rotation faces (where its player sits). */
export function facingEdge(rotation: number): Edge {
  const quarter = Math.round(normalizeAngle(rotation) / 90) % 4;
  return (['bottom', 'left', 'top', 'right'] as const)[quarter] as Edge;
}

type Cell = { x: number; y: number; w: number; h: number; rotation: number };

/** Cells in a landscape frame (long side horizontal), in seat order. */
function landscapeCells(count: number, long: number, short: number, gutter: number): Cell[] {
  if (count === 2) {
    const half = (long - gutter) / 2;
    return [
      { x: 0, y: 0, w: half, h: short, rotation: 90 },
      { x: half + gutter, y: 0, w: half, h: short, rotation: 270 },
    ];
  }
  const [top, bottom] = ROWS[count] as readonly [number, number];
  const rowH = (short - gutter) / 2;
  const topW = long / top;
  const bottomW = long / bottom;
  // Clockwise from the bottom-left: bottom-left, then the top row left → right, then the rest of
  // the bottom row right → left.
  const cells: Cell[] = [{ x: 0, y: rowH + gutter, w: bottomW, h: rowH, rotation: 0 }];
  for (let i = 0; i < top; i++) cells.push({ x: i * topW, y: 0, w: topW, h: rowH, rotation: 180 });
  for (let i = bottom - 1; i >= 1; i--) {
    cells.push({ x: i * bottomW, y: rowH + gutter, w: bottomW, h: rowH, rotation: 0 });
  }
  return cells;
}

/** The preset layout for `count` seats on a `width` × `height` px board. */
export function presetLayout(
  count: number,
  width: number,
  height: number,
  options: LayoutOptions = DEFAULT_LAYOUT_OPTIONS,
): BoardLayout {
  const { gap, gutter } = options;
  const unit = Math.min(width, height);

  if (count <= 1) {
    const h = height - gutter;
    return {
      seats: [
        {
          seat: 1,
          cx: 0.5,
          cy: (gutter + h / 2) / height,
          w: (width - gap) / unit,
          h: (h - gap) / unit,
          rotation: 0,
        },
      ],
      toolbar: { cx: 0.5, cy: gutter / 2 / height, vertical: false },
    };
  }

  const portrait = height > width;
  const long = portrait ? height : width;
  const short = portrait ? width : height;
  const cells = landscapeCells(Math.min(count, 8), long, short, gutter);

  const seats = cells.map((cell, i): SeatPlacement => {
    const sideways = cell.rotation === 90 || cell.rotation === 270;
    const localW = (sideways ? cell.h : cell.w) - gap;
    const localH = (sideways ? cell.w : cell.h) - gap;
    const vx = cell.x + cell.w / 2;
    const vy = cell.y + cell.h / 2;
    // Portrait: turn the landscape frame 90° counter-clockwise (keeps clockwise seat order).
    const x = portrait ? vy : vx;
    const y = portrait ? height - vx : vy;
    return {
      seat: i + 1,
      cx: x / width,
      cy: y / height,
      w: localW / unit,
      h: localH / unit,
      rotation: normalizeAngle(cell.rotation + (portrait ? 270 : 0)),
    };
  });

  // The gutter runs between the two facing groups: vertical for 2 seats, horizontal otherwise
  // (in the landscape frame); portrait swaps it.
  const verticalInLandscape = count === 2;
  return {
    seats,
    toolbar: { cx: 0.5, cy: 0.5, vertical: portrait ? !verticalInLandscape : verticalInLandscape },
  };
}

export type Rect = { left: number; top: number; width: number; height: number };

/** The seat's own box in px (before rotation), positioned so its centre is at the placement. */
export function placementBox(p: SeatPlacement, width: number, height: number): Rect {
  const unit = Math.min(width, height);
  const w = p.w * unit;
  const h = p.h * unit;
  return { left: p.cx * width - w / 2, top: p.cy * height - h / 2, width: w, height: h };
}

/** The axis-aligned area the rotated seat covers on screen, px. */
export function footprint(p: SeatPlacement, width: number, height: number): Rect {
  const box = placementBox(p, width, height);
  const rad = (p.rotation * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const w = box.width * cos + box.height * sin;
  const h = box.width * sin + box.height * cos;
  return { left: p.cx * width - w / 2, top: p.cy * height - h / 2, width: w, height: h };
}

/** True when two rectangles overlap by more than `tolerance` px in both directions. */
export function rectsOverlap(a: Rect, b: Rect, tolerance = 0.5): boolean {
  const x = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
  const y = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
  return x > tolerance && y > tolerance;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** Moves a seat by a screen-space drag of (dx, dy) px; its centre stays on the board. */
export function moveSeat(
  p: SeatPlacement,
  dx: number,
  dy: number,
  width: number,
  height: number,
): SeatPlacement {
  return { ...p, cx: clamp01(p.cx + dx / width), cy: clamp01(p.cy + dy / height) };
}

/**
 * Rotation for a rotate handle that sits on the seat's local "up" side, dragged to (dx, dy) px
 * from the seat's centre. Rounded to whole degrees.
 */
export function angleFromPointer(dx: number, dy: number): number {
  if (dx === 0 && dy === 0) return 0;
  const degrees = (Math.atan2(dx, -dy) * 180) / Math.PI;
  return normalizeAngle(Math.round(degrees));
}

export function rotateSeat(p: SeatPlacement, rotation: number): SeatPlacement {
  return { ...p, rotation: normalizeAngle(rotation) };
}

/** Validates a placement read from storage. */
export function isSeatPlacement(value: unknown): value is SeatPlacement {
  if (typeof value !== 'object' || value === null) return false;
  const p = value as Record<string, unknown>;
  const finite = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  return (
    Number.isInteger(p.seat) &&
    finite(p.cx) &&
    finite(p.cy) &&
    finite(p.w) &&
    finite(p.h) &&
    finite(p.rotation) &&
    (p.w as number) > 0 &&
    (p.h as number) > 0
  );
}

/**
 * The placements to draw: a saved arrangement when it covers exactly these seats, otherwise the
 * preset.
 */
export function resolveLayout(
  seatIds: readonly SeatId[],
  arrangement: readonly SeatPlacement[] | null,
  width: number,
  height: number,
  options: LayoutOptions = DEFAULT_LAYOUT_OPTIONS,
): BoardLayout {
  const preset = presetLayout(seatIds.length, width, height, options);
  if (arrangement === null) return preset;
  const covered =
    arrangement.length === seatIds.length &&
    seatIds.every((id) => arrangement.some((p) => p.seat === id));
  return covered ? { ...preset, seats: [...arrangement] } : preset;
}
