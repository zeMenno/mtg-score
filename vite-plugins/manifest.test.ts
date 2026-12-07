import { describe, expect, it } from 'vitest';
import { THEME_COLOR, manifest } from './manifest';

describe('web app manifest', () => {
  const m = manifest('/mtg-score/');

  it('has the fields browsers need to install the app', () => {
    expect(m).toMatchObject({
      name: 'MTG Score',
      short_name: 'MTG Score',
      start_url: '/mtg-score/',
      scope: '/mtg-score/',
      id: '/mtg-score/',
      display: 'standalone',
      theme_color: THEME_COLOR,
      background_color: THEME_COLOR,
    });
  });

  it('declares 192, 512 and maskable 512 PNG icons', () => {
    expect(m.icons).toEqual([
      expect.objectContaining({ sizes: '192x192', type: 'image/png', purpose: 'any' }),
      expect.objectContaining({ sizes: '512x512', type: 'image/png', purpose: 'any' }),
      expect.objectContaining({ sizes: '512x512', type: 'image/png', purpose: 'maskable' }),
    ]);
  });

  it('uses the dark theme colour', () => {
    expect(THEME_COLOR).toBe('#0b0d12');
  });
});
