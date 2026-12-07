import { useT } from '../../i18n';
import { useInstall } from '../platform/useInstall';
import { Icon } from './Icon';
import { buttonClass } from './styles';

/** "Install app" button (when the browser offers it) and the iOS Add-to-Home-Screen hint. */
export function InstallPrompt() {
  const t = useT();
  const { canPrompt, install, showIosHint, dismissIosHint } = useInstall();
  return (
    <>
      {canPrompt && (
        <button
          type="button"
          className={buttonClass.secondary}
          onClick={install}
          data-testid="install-button"
        >
          <Icon name="download" />
          {t('install.button')}
        </button>
      )}
      {showIosHint && (
        <div
          role="note"
          className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3 pl-4 text-ink"
          data-testid="ios-install-hint"
        >
          <Icon name="share" className="shrink-0 text-accent" />
          <p className="flex-1 text-sm">{t('install.iosHint')}</p>
          <button
            type="button"
            className={buttonClass.icon}
            onClick={dismissIosHint}
            aria-label={t('install.iosHintDismiss')}
            data-testid="ios-install-hint-dismiss"
          >
            <Icon name="close" />
          </button>
        </div>
      )}
    </>
  );
}
