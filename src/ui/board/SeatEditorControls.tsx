import type { KeyboardEvent, PointerEvent } from 'react';
import { useT } from '../../i18n';
import { Icon } from '../components/Icon';

export type EditorHandlers = {
  onPointerDown: (e: PointerEvent<HTMLElement>) => void;
  onPointerMove: (e: PointerEvent<HTMLElement>) => void;
  onPointerUp: (e: PointerEvent<HTMLElement>) => void;
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
};

/**
 * Table editor controls drawn inside a seat (so they rotate with it): the whole seat is a move
 * handle; the round handle on the seat's far side turns it.
 */
export function SeatEditorControls({
  seat,
  name,
  rotation,
  move,
  rotate,
}: {
  seat: number;
  name: string;
  rotation: number;
  move: EditorHandlers;
  rotate: EditorHandlers;
}) {
  const t = useT();
  return (
    <>
      <button
        type="button"
        className="absolute inset-0 z-10 flex cursor-move touch-none items-center justify-center rounded-seat bg-canvas/40 outline-offset-[-6px]"
        aria-label={t('editor.move', { name })}
        data-testid={`seat-${seat}-move`}
        {...move}
      >
        <Icon name="move" width={40} height={40} className="opacity-70" />
      </button>
      <button
        type="button"
        className="absolute top-1 left-1/2 z-20 flex size-11 -translate-x-1/2 cursor-grab touch-none items-center justify-center rounded-full border-2 border-ink bg-accent text-accent-ink shadow-lg"
        aria-label={t('editor.rotate', { name, degrees: Math.round(rotation) })}
        data-testid={`seat-${seat}-rotate`}
        {...rotate}
      >
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
          <path
            d="M20 12a8 8 0 1 1-2.3-5.6M20 4v4h-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
    </>
  );
}
