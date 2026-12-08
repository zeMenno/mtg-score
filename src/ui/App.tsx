import { MotionConfig } from 'motion/react';
import { Suspense, lazy, useEffect, useRef } from 'react';
import { useLocale, useT } from '../i18n';
import { useGame } from '../store/game';
import { useSettings } from '../store/settings';
import { ParticleCanvas } from './anim/ParticleCanvas';
import { useCalm } from './anim/useCalm';
import { PwaToast } from './components/PwaToast';
import { THEME_META_COLOR, documentTitle } from './documentMeta';
import { useRoute, type Route } from './router';
import { GameScreen } from './screens/GameScreen';
import { HomeScreen } from './screens/HomeScreen';
import { NotFoundScreen } from './screens/NotFoundScreen';
import { SetupScreen } from './screens/SetupScreen';
import { SettingsScreen } from './screens/SettingsScreen';

// Rooms (protocol, lobby, phone and TV views) load on first use; the service worker precaches them.
const RoomScreen = lazy(() =>
  import('./screens/RoomScreen').then((m) => ({ default: m.RoomScreen })),
);

function RoomLoading() {
  return <div className="min-h-dvh" role="status" aria-busy="true" data-testid="room-loading" />;
}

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
    case 'host':
    case 'room':
      return (
        <Suspense fallback={<RoomLoading />}>
          <RoomScreen
            room={route.name === 'host' ? null : route.room}
            display={route.name === 'room' && route.display}
          />
        </Suspense>
      );
    case 'notFound':
      return <NotFoundScreen />;
  }
}

/** Mirrors settings onto <html>: lang, data-theme and the theme-color meta tag. */
function useDocumentSettings(route: Route) {
  const t = useT();
  const locale = useLocale();
  const theme = useSettings((s) => s.theme);
  const calm = useCalm();

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    // Calm mode or reduced motion: CSS turns off shake, pulsing and flying (src/ui/anim/anim.css).
    document.documentElement.dataset.calm = String(calm);
  }, [calm]);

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
  // Creating a room continues on /r/<number> without a new screen.
  useFocusOnNavigate(route.name === 'room' || route.name === 'host' ? 'room' : route.name);
  const calm = useCalm();
  return (
    <MotionConfig reducedMotion={calm ? 'always' : 'user'}>
      <Screen route={route} />
      <ParticleCanvas />
      <PwaToast quiet={route.name === 'game' || route.name === 'room' || route.name === 'host'} />
    </MotionConfig>
  );
}
