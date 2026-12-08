import { useEffect } from 'react';
import type { Notice } from '../../core/room/node';
import { useT, type TFunction } from '../../i18n';
import type { RoomNotice } from '../../store/room';
import { useRoom } from '../../store/rooms';
import { Icon } from '../components/Icon';

const SHOW_MS = 4000;

function noticeText(notice: Notice, t: TFunction, self: string): string {
  switch (notice.kind) {
    case 'rejected':
      return t(`notice.reason.${notice.reason}`);
    case 'lobbyRejected':
      return notice.reason === 'seatTaken' ? t('notice.seatTaken') : t('notice.notAllowed');
    case 'hostChanged':
      return notice.self || notice.hostId === self ? t('notice.youHost') : t('notice.newHost');
    default:
      return '';
  }
}

/** Short messages from the room: a refused change, a taken seat, a new host. */
export function RoomNotices() {
  const t = useT();
  const notices = useRoom((s) => s.notices);
  const self = useRoom((s) => s.deviceId);
  const visible = notices.filter((n) => noticeText(n.notice, t, self) !== '');
  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-3 z-50 flex flex-col items-center gap-2 px-3"
      aria-live="polite"
    >
      {visible.map((n) => (
        <NoticeToast key={n.id} item={n} text={noticeText(n.notice, t, self)} />
      ))}
    </div>
  );
}

function NoticeToast({ item, text }: { item: RoomNotice; text: string }) {
  const t = useT();
  useEffect(() => {
    const handle = setTimeout(() => useRoom.getState().dismissNotice(item.id), SHOW_MS);
    return () => clearTimeout(handle);
  }, [item.id]);
  const notice = item.notice;
  return (
    <div
      role="status"
      className="pointer-events-auto flex w-full max-w-md items-center gap-2 rounded-2xl border border-line bg-raised px-4 py-2 shadow-xl"
      data-testid="room-notice"
      data-kind={notice.kind}
      data-reason={'reason' in notice ? notice.reason : ''}
    >
      <span className="flex-1">{text}</span>
      <button
        type="button"
        className="inline-flex min-h-tap min-w-tap items-center justify-center rounded-full hover:bg-line"
        onClick={() => useRoom.getState().dismissNotice(item.id)}
        aria-label={t('pwa.close')}
      >
        <Icon name="close" />
      </button>
    </div>
  );
}
