import { useEffect } from 'react';
import { useT } from '../../i18n';
import { applyUpdate, dismissPwaToast, usePwaStore } from '../platform/pwa';
import { Icon } from './Icon';
import { buttonClass } from './styles';

/** How long the "ready to work offline" note stays up. */
export const OFFLINE_READY_MS = 4000;

/**
 * Service-worker status: "ready offline" note and the "new version → Update" prompt.
 * `quiet` (on the game board) hides the offline note so it never covers a seat; the update
 * prompt still shows.
 */
export function PwaToast({ quiet = false }: { quiet?: boolean }) {
  const t = useT();
  const { offlineReady, needRefresh } = usePwaStore();

  useEffect(() => {
    if (!offlineReady || needRefresh) return undefined;
    const timer = window.setTimeout(dismissPwaToast, OFFLINE_READY_MS);
    return () => window.clearTimeout(timer);
  }, [offlineReady, needRefresh]);

  if (!needRefresh && (!offlineReady || quiet)) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-line bg-raised p-3 pl-4 shadow-lg"
      data-testid={needRefresh ? 'pwa-update-toast' : 'pwa-offline-ready-toast'}
    >
      <p className="flex-1">{needRefresh ? t('pwa.updateAvailable') : t('pwa.offlineReady')}</p>
      {needRefresh && (
        <button
          type="button"
          className={buttonClass.primary}
          onClick={() => void applyUpdate()}
          data-testid="pwa-update-reload"
        >
          {t('pwa.reload')}
        </button>
      )}
      <button
        type="button"
        className={buttonClass.icon}
        onClick={dismissPwaToast}
        aria-label={t('pwa.close')}
        data-testid="pwa-toast-close"
      >
        <Icon name="close" />
      </button>
    </div>
  );
}
