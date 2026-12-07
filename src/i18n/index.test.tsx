import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useSettings } from '../store/settings';
import { browserLanguages, createT, useLocale, useT } from './index';

function Probe() {
  const t = useT();
  const locale = useLocale();
  return (
    <p data-testid="probe" data-locale={locale}>
      {t('home.newGame')}
    </p>
  );
}

describe('createT', () => {
  it('translates for a fixed locale with English fallback', () => {
    expect(createT('en')('home.newGame')).toBe('New game');
    expect(createT('nl')('home.newGame')).toBe('Nieuw spel');
    expect(createT('nl')('settings.version', { version: '1.2.3' })).toBe('Versie 1.2.3');
    expect(createT('en')('settings.relays.count', { count: 1 })).toBe('Using 1 custom relay.');
    expect(createT('en')('settings.relays.count', { count: 2 })).toBe('Using 2 custom relays.');
  });
});

describe('browserLanguages', () => {
  it('prefers navigator.languages', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['nl-NL', 'en']);
    expect(browserLanguages()).toEqual(['nl-NL', 'en']);
  });

  it('falls back to navigator.language', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue([]);
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('nl');
    expect(browserLanguages()).toEqual(['nl']);
  });

  it('returns [] without a navigator', () => {
    vi.stubGlobal('navigator', undefined);
    expect(browserLanguages()).toEqual([]);
  });
});

describe('useT', () => {
  beforeEach(() => {
    useSettings.setState({ language: 'auto' });
  });

  it('follows the browser language in auto mode', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['nl-NL']);
    render(<Probe />);
    expect(screen.getByTestId('probe')).toHaveTextContent('Nieuw spel');
    expect(screen.getByTestId('probe')).toHaveAttribute('data-locale', 'nl');
  });

  it('re-renders when the language setting changes', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);
    render(<Probe />);
    expect(screen.getByTestId('probe')).toHaveTextContent('New game');
    act(() => {
      useSettings.getState().setLanguage('nl');
    });
    expect(screen.getByTestId('probe')).toHaveTextContent('Nieuw spel');
    act(() => {
      useSettings.getState().setLanguage('en');
    });
    expect(screen.getByTestId('probe')).toHaveTextContent('New game');
  });
});
