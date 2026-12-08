import type { TFunction } from '../i18n';
import type { Theme } from '../store/settings';
import type { Route } from './router';

/** theme-color per theme, so the browser/OS chrome matches the canvas. */
export const THEME_META_COLOR: Record<Theme, string> = { dark: '#0b0d12', oled: '#000000' };

/** The browser tab / task switcher title for a route. */
export function documentTitle(route: Route, t: TFunction): string {
  const app = t('app.name');
  switch (route.name) {
    case 'home':
      return app;
    case 'new':
      return `${t('setup.title')} · ${app}`;
    case 'game':
      return `${t('game.title')} · ${app}`;
    case 'settings':
      return `${t('settings.title')} · ${app}`;
    case 'host':
      return `${t('room.createTitle')} · ${app}`;
    case 'room':
      return `${t('room.title', { room: route.room })} · ${app}`;
    case 'notFound':
      return `${t('notFound.title')} · ${app}`;
  }
}
