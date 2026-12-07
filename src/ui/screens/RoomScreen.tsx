import { useT } from '../../i18n';
import { AppShell } from '../components/AppShell';
import { cardClass } from '../components/styles';

/** Placeholder for the room flow (P3): proves deep links like /r/123456 resolve, also offline. */
export function RoomScreen({ room, display }: { room: string; display: boolean }) {
  const t = useT();
  return (
    <AppShell title={t('room.title', { room })}>
      <section
        className={`${cardClass} flex flex-col items-center gap-3 text-center`}
        data-testid="room-screen"
        data-role={display ? 'display' : 'player'}
      >
        <p
          className="text-display font-extrabold tracking-[0.15em] tabular-nums"
          data-testid="room-number"
        >
          {room}
        </p>
        {display && (
          <p className="text-seat text-accent" data-testid="room-display-badge">
            {t('room.display')}
          </p>
        )}
        <p className="text-ink-muted">{t('room.comingSoon')}</p>
      </section>
    </AppShell>
  );
}
