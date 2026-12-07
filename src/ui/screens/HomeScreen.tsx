import { useId, useState, type SyntheticEvent } from 'react';
import { useT } from '../../i18n';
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

  const join = (event: SyntheticEvent) => {
    event.preventDefault();
    if (valid) navigate(pathFor({ name: 'room', room, display: false }));
  };

  return (
    <AppShell title={t('app.name')} showHome={false}>
      <div data-testid="home-screen" className="flex flex-col gap-5">
        <p className="text-center text-seat text-ink-muted">{t('app.tagline')}</p>

        <section className={`${cardClass} flex flex-col gap-3`}>
          <Link to="/game" className={buttonClass.primary} data-testid="home-new-game">
            {t('home.newGame')}
          </Link>
          <p className="text-center text-sm text-ink-muted">{t('home.newGameHint')}</p>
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
