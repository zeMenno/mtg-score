import { useEffect } from 'react';
import { revertDraft } from '../../core/game/undo';
import { TABLE_ACTOR } from '../../core/game/types';
import { useT } from '../../i18n';
import { useRoom } from '../../store/rooms';
import { Icon } from '../components/Icon';

export type Toast = {
  id: string;
  kind: 'turn' | 'damage';
  /** The event Undo reverts. */
  eventId: string;
  text: string;
  /** When it disappears (device clock). */
  until: number;
};

/** "Turn passed to Bas · Undo" for a few seconds; Undo reverts the event. */
export function UndoToast({ toast, onDone }: { toast: Toast; onDone: () => void }) {
  const t = useT();
  useEffect(() => {
    const handle = setTimeout(onDone, Math.max(0, toast.until - Date.now()));
    return () => clearTimeout(handle);
  }, [toast.until, onDone]);
  const undo = () => {
    useRoom.getState().submit([revertDraft(toast.eventId, TABLE_ACTOR)]);
    onDone();
  };
  return (
    <div
      role="status"
      className="pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-2xl border border-line bg-raised px-4 py-2 shadow-2xl"
      data-testid="undo-toast"
      data-kind={toast.kind}
      data-event={toast.eventId}
    >
      <span className="flex-1">{toast.text}</span>
      <button
        type="button"
        className="inline-flex min-h-tap items-center gap-1 rounded-xl px-3 font-semibold text-accent hover:bg-line"
        onClick={undo}
        data-testid="undo-toast-undo"
      >
        <Icon name="undo" />
        {t('board.undo')}
      </button>
    </div>
  );
}
