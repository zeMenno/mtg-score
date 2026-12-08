import { useT } from '../../i18n';
import { useRoom } from '../../store/rooms';
import { cardClass } from '../components/styles';
import { RoomQr } from './RoomQr';
import { roomUrl } from './roomUrl';

/** The room number in big digits plus a QR code that opens the room on another phone. */
export function RoomShare({ compact = false }: { compact?: boolean }) {
  const t = useT();
  const room = useRoom((s) => s.room) ?? '';
  const url = roomUrl(room);
  return (
    <section
      className={`${cardClass} flex flex-col items-center gap-3 text-center`}
      aria-labelledby="room-share-title"
      data-testid="room-share"
    >
      <h2 id="room-share-title" className="text-sm text-ink-muted">
        {t('room.numberLabel')}
      </h2>
      <p
        className="text-display font-extrabold tracking-[0.15em] tabular-nums"
        data-testid="room-number"
      >
        {room}
      </p>
      {!compact && (
        <>
          <RoomQr value={url} label={t('room.qrLabel', { room })} testId="room-qr" />
          <p className="text-sm text-ink-muted">{t('room.shareHint')}</p>
          <a className="text-sm break-all text-accent underline" href={url} data-testid="room-link">
            {url}
          </a>
        </>
      )}
    </section>
  );
}
