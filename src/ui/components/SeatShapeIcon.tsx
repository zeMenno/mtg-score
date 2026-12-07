import type { SeatShape } from '../theme/seats';

const SHAPES: Record<SeatShape, string> = {
  circle: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Z',
  square: 'M5 5h14v14H5Z',
  triangle: 'M12 4 21 20H3Z',
  diamond: 'M12 3 21 12 12 21 3 12Z',
  star: 'M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.5 6.6 19.5l1.2-6-4.5-4.2 6.1-.7Z',
  hexagon: 'M7.5 4h9l4.5 8-4.5 8h-9L3 12Z',
  cross: 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z',
  heart: 'M12 20s-8-4.9-8-10.3A4.4 4.4 0 0 1 12 7a4.4 4.4 0 0 1 8 2.7C20 15.1 12 20 12 20Z',
};

/** The seat's shape (so colour is never the only cue), filled with its colour. */
export function SeatShapeIcon({
  shape,
  color,
  size = 20,
}: {
  shape: SeatShape;
  color: string;
  size?: number;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      className="shrink-0"
    >
      <path d={SHAPES[shape]} fill={color} />
    </svg>
  );
}
