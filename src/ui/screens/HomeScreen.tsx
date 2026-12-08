import { useEffect, useId, useState, type SyntheticEvent } from 'react';
import { useT } from '../../i18n';
import { useGame } from '../../store/game';
import { seatName } from '../board/seatText';
import { AppShell } from '../components/AppShell';
import { InstallPrompt } from '../components/InstallPrompt';
import { buttonClass, cardClass, inputClass } from '../components/styles';
import { Link, isRoomNumber, navigate, pathFor } from '../router';
import { sanitizeRoomInput } from './roomInput';

export function HomeScreen() {
  const t = useT();
  const inputId = useId();
  const hintId = useId();
  const [room, setRoom] = useState('');
  const valid = isRoomNumber(room);
  const status = useGame((s) => s.status);
  const load = useGame((s) => s.load);
  const game = useGame((s) => s.game);
  const resumable = status === 'ready' && game.phase === 'playing';

  useEffect(() => {
    if (status === 'idle') void load();
  }, [status, load]);

  const join = (event: SyntheticEvent) => {
    event.preventDefault();
    if (valid) navigate(pathFor({ name: 'room', room, display: false }));
  };

  return (
    <AppShell title={t('app.name')} showHome={false}>
      <div data-testid="home-screen" className="flex flex-col gap-5">
        <p className="text-center text-seat text-ink-muted">{t('app.tagline')}</p>

        {resumable && (
          <section
            className={`${cardClass} flex flex-col gap-3 border-accent/60`}
            aria-labelledby={`${inputId}-resume`}
            data-testid="home-resume"
          >
            <h2 id={`${inputId}-resume`} className="text-seat font-semibold">
              {t('home.resumeTitle')}
            </h2>
            <p className="text-ink-muted" data-testid="home-resume-summary">
              {t('home.resumePlayers', { count: game.seats.length, life: game.startingLife })}
            </p>
            <p className="truncate text-sm" data-testid="home-resume-names">
              {game.seats.map((seat) => seatName(seat, t)).join(' · ')}
            </p>
            <Link to="/game" className={buttonClass.primary} data-testid="home-resume-continue">
              {t('home.resume')}
            </Link>
          </section>
        )}

        <section className={`${cardClass} flex flex-col gap-3`}>
          <Link
            to="/new"
            className={resumable ? buttonClass.secondary : buttonClass.primary}
            data-testid="home-new-game"
          >
            {t('home.newGame')}
          </Link>
          <p className="text-center text-sm text-ink-muted">{t('home.newGameHint')}</p>
        </section>

        <section className={`${cardClass} flex flex-col gap-3`}>
          <Link to="/host" className={buttonClass.secondary} data-testid="home-create-room">
            {t('home.createRoom')}
          </Link>
          <p className="text-center text-sm text-ink-muted">{t('home.createRoomHint')}</p>
        </section>

        <section className={cardClass} aria-labelledby={`${inputId}-heading`}>
          <h2 id={`${inputId}-heading`} className="mb-1 text-seat font-semibold">
            {t('home.joinRoom')}
          </h2>
          <p id={hintId} className="mb-3 text-sm text-ink-muted">
            {t('home.joinHint')}
          </p>
          <form className="flex gap-2" onSubmit={join} data-testid="home-join-form">
            <label htmlFor={inputId} className="sr-only">
              {t('home.roomNumber')}
            </label>
            <input
              id={inputId}
              className={`${inputClass} text-center text-2xl tracking-[0.3em] tabular-nums placeholder:opacity-40`}
              inputMode="numeric"
              autoComplete="off"
              enterKeyHint="go"
              pattern="[0-9]{6}"
              maxLength={6}
              placeholder="123456"
              aria-describedby={hintId}
              aria-invalid={room.length === 6 ? !valid : undefined}
              value={room}
              onChange={(e) => setRoom(sanitizeRoomInput(e.target.value))}
              data-testid="home-join-input"
            />
            <button
              type="submit"
              className={buttonClass.primary}
              disabled={!valid}
              data-testid="home-join-submit"
            >
              {t('home.join')}
            </button>
          </form>
        </section>

        <InstallPrompt />
      </div>
    </AppShell>
  );
}
