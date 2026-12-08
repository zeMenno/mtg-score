import { describe, expect, it } from 'vitest';
import { createT } from '../i18n';
import { THEME_META_COLOR, documentTitle } from './documentMeta';

describe('documentTitle', () => {
  const t = createT('nl');
  it('titles every route', () => {
    expect(documentTitle({ name: 'home' }, t)).toBe('MTG Score');
    expect(documentTitle({ name: 'new' }, t)).toBe('Nieuw spel · MTG Score');
    expect(documentTitle({ name: 'game' }, t)).toBe('Spel · MTG Score');
    expect(documentTitle({ name: 'room', room: '123456', display: true }, t)).toBe(
      'Kamer 123456 · MTG Score',
    );
    expect(documentTitle({ name: 'host' }, t)).toBe('Kamer maken · MTG Score');
    expect(documentTitle({ name: 'notFound', path: '/x' }, t)).toBe(
      'Pagina niet gevonden · MTG Score',
    );
  });

  it('matches the canvas colours', () => {
    expect(THEME_META_COLOR).toEqual({ dark: '#0b0d12', oled: '#000000' });
  });
});
