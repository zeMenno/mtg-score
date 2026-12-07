import type { ReactNode } from 'react';
import { useT } from '../../i18n';
import { Link } from '../router';
import { FullscreenToggle } from './FullscreenToggle';
import { Icon } from './Icon';
import { buttonClass } from './styles';

type AppShellProps = {
  /** Screen heading (also announced on navigation). */
  title: string;
  /** Show a back-to-home link instead of nothing on the left. */
  showHome?: boolean;
  /** Show the settings link on the right. */
  showSettings?: boolean;
  children: ReactNode;
};

/** Top bar + main landmark shared by every screen. Respects the safe areas of notched phones. */
export function AppShell({ title, showHome = true, showSettings = true, children }: AppShellProps) {
  const t = useT();
  return (
    <div className="flex min-h-dvh flex-col pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]">
      <header className="grid grid-cols-[1fr_auto_1fr] items-center gap-1 px-2 py-2">
        <div className="flex min-w-tap justify-start">
          {showHome && (
            <Link
              to="/"
              className={buttonClass.icon}
              aria-label={t('nav.home')}
              data-testid="nav-home"
            >
              <Icon name="back" />
            </Link>
          )}
        </div>
        <h1
          id="main-heading"
          tabIndex={-1}
          className="truncate text-center text-title font-bold outline-none"
          data-testid="screen-title"
        >
          {title}
        </h1>
        <div className="flex min-w-tap justify-end">
          <FullscreenToggle />
          {showSettings && (
            <Link
              to="/settings"
              className={buttonClass.icon}
              aria-label={t('nav.settings')}
              title={t('nav.settings')}
              data-testid="nav-settings"
            >
              <Icon name="settings" />
            </Link>
          )}
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 px-4 pb-6">
        {children}
      </main>
    </div>
  );
}
