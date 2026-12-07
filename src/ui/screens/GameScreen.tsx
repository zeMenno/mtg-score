import { useT } from '../../i18n';
import { AppShell } from '../components/AppShell';
import { WakeLockStatus } from '../components/WakeLockStatus';
import { cardClass } from '../components/styles';
import { useWakeLock } from '../platform/useWakeLock';

/** Placeholder game screen (the board arrives in P1). Keeps the screen on while open. */
export function GameScreen() {
  const t = useT();
  const wakeLock = useWakeLock(true);
  return (
    <AppShell title={t('game.title')}>
      <section
        className={`${cardClass} flex flex-col items-center gap-3 text-center`}
        data-testid="game-screen"
      >
        <p className="text-ink-muted">{t('game.comingSoon')}</p>
        <WakeLockStatus state={wakeLock} />
      </section>
    </AppShell>
  );
}
