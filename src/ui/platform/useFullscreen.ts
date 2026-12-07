import { useCallback, useSyncExternalStore } from 'react';
import { isFullscreen, isFullscreenSupported, toggleFullscreen } from './fullscreen';

function subscribe(onChange: () => void): () => void {
  document.addEventListener('fullscreenchange', onChange);
  return () => document.removeEventListener('fullscreenchange', onChange);
}

const getSnapshot = () => isFullscreen();

export function useFullscreen(): { supported: boolean; active: boolean; toggle: () => void } {
  const active = useSyncExternalStore(subscribe, getSnapshot);
  const toggle = useCallback(() => {
    void toggleFullscreen();
  }, []);
  return { supported: isFullscreenSupported(), active, toggle };
}
