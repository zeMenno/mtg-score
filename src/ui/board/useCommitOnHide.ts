import { useEffect } from 'react';

/**
 * Commits pending life input when the page is hidden or closed (switching apps, locking the
 * phone, closing the tab) and when the board unmounts, so a pause is never needed to be safe.
 */
export function useCommitOnHide(flush: () => void): void {
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [flush]);
}
