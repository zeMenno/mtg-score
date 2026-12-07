import { useEffect, useRef } from 'react';
import { useLocale, useT } from '../i18n';
import { useGame } from '../store/game';
import { useSettings } from '../store/settings';
import { PwaToast } from './components/PwaToast';
import { THEME_META_COLOR, documentTitle } from './documentMeta';
import { useRoute, type Route } from './router';
import { GameScreen } from './screens/GameScreen';
import { HomeScreen } from './screens/HomeScreen';
import { NotFoundScreen } from './screens/NotFoundScreen';
import { RoomScreen } from './screens/RoomScreen';
import { SetupScreen } from './screens/SetupScreen';
import { SettingsScreen } from './screens/SettingsScreen';

function Screen({ route }: { route: Route }) {
  switch (route.name) {
    case 'home':
      return <HomeScreen />;
    case 'new':
      return <SetupScreen />;
    case 'game':
      return <GameScreen />;
    case 'settings':
      return <SettingsScreen />;
    case 'room':
      return <RoomScreen room={route.room} display={route.display} />;
    case 'notFound':
      return <NotFoundScreen />;
  }
}

/** Mirrors settings onto <html>: lang, data-theme and the theme-color meta tag. */
function useDocumentSettings(route: Route) {
  const t = useT();
  const locale = useLocale();
  const theme = useSettings((s) => s.theme);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', THEME_META_COLOR[theme]);
  }, [theme]);

  useEffect(() => {
    document.title = documentTitle(route, t);
  }, [route, t]);
}

/** Moves focus to the new screen's heading after in-app navigation (not on first load). */
function useFocusOnNavigate(key: string) {
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    document.getElementById('main-heading')?.focus({ preventScroll: true });
  }, [key]);
}

export function App() {
  const route = useRoute();
  useEffect(() => {
    // Resume the current game (if any) as early as possible.
    void useGame.getState().load();
  }, []);
  useDocumentSettings(route);
  useFocusOnNavigate(route.name === 'room' ? `room:${route.room}` : route.name);
  return (
    <>
      <Screen route={route} />
      <PwaToast quiet={route.name === 'game'} />
    </>
  );
}
