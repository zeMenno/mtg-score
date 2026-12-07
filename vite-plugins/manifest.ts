import type { ManifestOptions } from 'vite-plugin-pwa';

/** Dark background shared by the manifest, the HTML theme-color and the icons. */
export const THEME_COLOR = '#0b0d12';

/** Web app manifest for the given base path (e.g. "/mtg-score/"). */
export function manifest(base: string): Partial<ManifestOptions> {
  return {
    id: base,
    name: 'MTG Score',
    short_name: 'MTG Score',
    description:
      'Commander life counter: shared tablet or every player on their own phone, works offline.',
    lang: 'en',
    dir: 'ltr',
    start_url: base,
    scope: base,
    display: 'standalone',
    orientation: 'any',
    background_color: THEME_COLOR,
    theme_color: THEME_COLOR,
    categories: ['games', 'utilities'],
    icons: [
      { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      {
        src: 'icons/icon-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
