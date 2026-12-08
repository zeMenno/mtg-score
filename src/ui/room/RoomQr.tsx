import { useMemo } from 'react';
import { encode } from 'uqr';

/** A QR code for `value` as crisp SVG (one path), dark modules on white with a quiet zone. */
export function RoomQr({
  value,
  label,
  testId,
}: {
  value: string;
  label: string;
  testId?: string;
}) {
  const qr = useMemo(() => encode(value, { ecc: 'M', border: 2 }), [value]);
  const path = useMemo(() => {
    let d = '';
    qr.data.forEach((row, y) =>
      row.forEach((on, x) => {
        if (on) d += `M${x} ${y}h1v1h-1z`;
      }),
    );
    return d;
  }, [qr]);
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${qr.size} ${qr.size}`}
      className="aspect-square w-full max-w-56 rounded-xl bg-white"
      shapeRendering="crispEdges"
      data-testid={testId}
      data-value={value}
    >
      <path d={path} fill="#000" />
    </svg>
  );
}
