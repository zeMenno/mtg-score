import { useState } from 'react';
import { PREF_KEYS, readPref, writePref } from '../../data/prefs';
import { isIos, isStandalone, promptInstall, useInstallStore } from './install';

export type InstallUi = {
  /** Show the "Install app" button (the browser offered installation). */
  canPrompt: boolean;
  install: () => void;
  /** Show the iOS "Share → Add to Home Screen" hint. */
  showIosHint: boolean;
  dismissIosHint: () => void;
};

function initialIosHint(): boolean {
  return (
    isIos(navigator) &&
    !isStandalone(window as Window & { navigator: { standalone?: boolean } }) &&
    readPref(PREF_KEYS.iosHintDismissed) !== '1'
  );
}

export function useInstall(): InstallUi {
  const canPrompt = useInstallStore((s) => s.deferred !== null && !s.installed);
  const [showIosHint, setShowIosHint] = useState(initialIosHint);
  return {
    canPrompt,
    install: () => void promptInstall(),
    showIosHint,
    dismissIosHint: () => {
      writePref(PREF_KEYS.iosHintDismissed, '1');
      setShowIosHint(false);
    },
  };
}
