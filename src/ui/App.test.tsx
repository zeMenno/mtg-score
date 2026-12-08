import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setupFor } from '../core/game/testkit';
import { getDb } from '../data/db';
import { useGame } from '../store/game';
import { loadSettings, useSettings } from '../store/settings';
import { App } from './App';

// Rooms run over an in-memory transport that never connects (no WebRTC in jsdom).
vi.mock('../net/trystero', () => ({
  createTrysteroTransport: () => ({
    join: () => undefined,
    leave: () => undefined,
    send: () => undefined,
    onMessage: () => () => undefined,
    onPeerJoin: () => () => undefined,
    onPeerLeave: () => () => undefined,
    peers: () => [],
  }),
}));

function renderAt(path: string) {
  window.history.replaceState(null, '', path);
  return render(<App />);
}

beforeEach(async () => {
  await Promise.all(getDb().tables.map((table) => table.clear()));
  useGame.setState({ status: 'idle' });
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);
  useSettings.setState(loadSettings());
  document.head.innerHTML = '<meta name="theme-color" content="#0b0d12">';
});

describe('App routing', () => {
  it('renders the home screen at the base', () => {
    renderAt('/');
    expect(screen.getByTestId('home-screen')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('MTG Score');
    expect(document.title).toBe('MTG Score');
    expect(screen.queryByTestId('nav-home')).not.toBeInTheDocument();
  });

  it.each([
    ['/new', 'setup-screen', 'New game · MTG Score'],
    ['/game', 'game-loading', 'Game · MTG Score'],
    ['/settings', 'settings-screen', 'Settings · MTG Score'],
    ['/r/123456', 'room-screen', 'Room 123456 · MTG Score'],
    ['/r/12345', 'not-found-screen', 'Page not found · MTG Score'],
    ['/whatever', 'not-found-screen', 'Page not found · MTG Score'],
  ])('%s renders %s', async (path, testId, title) => {
    renderAt(path);
    // The room screen loads lazily; the others render at once (/game moves on to /new after).
    const element =
      testId === 'room-screen' ? await screen.findByTestId(testId) : screen.getByTestId(testId);
    expect(element).toBeInTheDocument();
    expect(document.title).toBe(title);
  });

  it('shows the room number and display role', async () => {
    renderAt('/r/654321?display');
    expect(await screen.findByTestId('room-number')).toHaveTextContent('654321');
    expect(screen.getByTestId('room-screen')).toHaveAttribute('data-role', 'display');
    expect(screen.getByTestId('room-display-badge')).toBeInTheDocument();
  });

  it('marks a normal room link as the player role', async () => {
    renderAt('/r/654321');
    expect(await screen.findByTestId('room-screen')).toHaveAttribute('data-role', 'player');
    expect(screen.queryByTestId('room-display-badge')).not.toBeInTheDocument();
  });

  it('/host asks for a name, then creates a room', async () => {
    renderAt('/host');
    expect(await screen.findByTestId('room-name-form')).toBeInTheDocument();
    expect(document.title).toBe('Create a room · MTG Score');
    await userEvent.type(screen.getByTestId('room-name-input'), 'Menno');
    await userEvent.click(screen.getByTestId('room-join-player'));
    expect(await screen.findByTestId('room-creating')).toBeInTheDocument();
    expect(localStorage.getItem('mtgscore.playerName')).toBe('Menno');
  });

  it('navigates between screens and focuses the new heading', async () => {
    renderAt('/');
    await userEvent.click(screen.getByTestId('nav-settings'));
    expect(screen.getByTestId('settings-screen')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    await userEvent.click(screen.getByTestId('nav-home'));
    expect(screen.getByTestId('home-screen')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('home-new-game'));
    expect(screen.getByTestId('setup-screen')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/new');
  });

  it('sends /game to the setup when there is no game', async () => {
    renderAt('/game');
    expect(await screen.findByTestId('setup-screen')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/new');
  });

  it('does not steal focus on first load', () => {
    renderAt('/settings');
    expect(screen.getByRole('heading', { level: 1 })).not.toHaveFocus();
  });

  it('links home from the not-found screen', async () => {
    renderAt('/nope');
    await userEvent.click(screen.getByTestId('not-found-home'));
    expect(screen.getByTestId('home-screen')).toBeInTheDocument();
  });

  it('shows the wake lock state in the game menu', async () => {
    await useGame.getState().startGame(setupFor(2));
    renderAt('/game');
    await userEvent.click(await screen.findByTestId('game-menu'));
    expect(screen.getByTestId('wakelock-status')).toHaveAttribute('data-state', 'unsupported');
  });
});

describe('home: join a room', () => {
  it('only accepts 6 digits and navigates to the room', async () => {
    renderAt('/');
    const input = screen.getByTestId('home-join-input');
    const submit = screen.getByTestId('home-join-submit');
    expect(submit).toBeDisabled();
    await userEvent.type(input, '12a3-45');
    expect(input).toHaveValue('12345');
    expect(submit).toBeDisabled();
    expect(input).not.toHaveAttribute('aria-invalid');
    await userEvent.type(input, '67');
    expect(input).toHaveValue('123456');
    expect(input).toHaveAttribute('aria-invalid', 'false');
    await userEvent.click(submit);
    expect(window.location.pathname).toBe('/r/123456');
    expect(await screen.findByTestId('room-number')).toHaveTextContent('123456');
  });

  it('submits with Enter', async () => {
    renderAt('/');
    await userEvent.type(screen.getByTestId('home-join-input'), '000042{Enter}');
    expect(await screen.findByTestId('room-number')).toHaveTextContent('000042');
  });

  it('ignores Enter or a forced submit with an incomplete number', async () => {
    renderAt('/');
    await userEvent.type(screen.getByTestId('home-join-input'), '42{Enter}');
    fireEvent.submit(screen.getByTestId('home-join-form'));
    expect(screen.getByTestId('home-screen')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/');
  });
});

describe('settings', () => {
  it('switches the language, persists it and updates <html lang>', async () => {
    renderAt('/settings');
    expect(document.documentElement.lang).toBe('en');
    await userEvent.selectOptions(screen.getByTestId('settings-language'), 'nl');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Instellingen');
    expect(localStorage.getItem('mtgscore.lang')).toBe('nl');
    expect(document.documentElement.lang).toBe('nl');
    expect(document.title).toBe('Instellingen · MTG Score');
    await userEvent.selectOptions(screen.getByTestId('settings-language'), 'auto');
    expect(localStorage.getItem('mtgscore.lang')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Settings');
  });

  it('switches the theme and the theme-color meta', async () => {
    renderAt('/settings');
    expect(document.documentElement.dataset.theme).toBe('dark');
    await userEvent.selectOptions(screen.getByTestId('settings-theme'), 'oled');
    expect(document.documentElement.dataset.theme).toBe('oled');
    expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute(
      'content',
      '#000000',
    );
    expect(localStorage.getItem('mtgscore.theme')).toBe('oled');
  });

  it('ignores unknown select values', () => {
    renderAt('/settings');
    const theme = screen.getByTestId('settings-theme');
    act(() => {
      const option = document.createElement('option');
      option.value = 'neon';
      theme.appendChild(option);
    });
    return userEvent.selectOptions(theme, 'neon').then(() => {
      expect(useSettings.getState().theme).toBe('dark');
    });
  });

  it('validates, saves and resets the relay override', async () => {
    renderAt('/settings');
    const relays = screen.getByTestId('settings-relays');
    expect(screen.getByTestId('settings-relays-summary')).toHaveTextContent('default relays');

    await userEvent.type(relays, 'ws://localhost:7777{Enter}https://bad.example');
    await userEvent.click(screen.getByTestId('settings-relays-save'));
    expect(screen.getByTestId('settings-relays-error')).toHaveTextContent('https://bad.example');
    expect(relays).toHaveAttribute('aria-invalid', 'true');
    expect(localStorage.getItem('mtgscore.relays')).toBeNull();

    await userEvent.clear(relays);
    await userEvent.type(relays, ' ws://localhost:7777 {Enter}{Enter}wss://relay.example');
    expect(screen.queryByTestId('settings-relays-error')).not.toBeInTheDocument();
    await userEvent.click(screen.getByTestId('settings-relays-save'));
    expect(screen.getByTestId('settings-relays-saved')).toBeInTheDocument();
    expect(relays).toHaveValue('ws://localhost:7777\nwss://relay.example');
    expect(JSON.parse(localStorage.getItem('mtgscore.relays') ?? 'null')).toEqual([
      'ws://localhost:7777',
      'wss://relay.example',
    ]);
    expect(screen.getByTestId('settings-relays-summary')).toHaveTextContent(
      'Using 2 custom relays.',
    );

    await userEvent.click(screen.getByTestId('settings-relays-reset'));
    expect(relays).toHaveValue('');
    expect(localStorage.getItem('mtgscore.relays')).toBeNull();
    expect(screen.getByTestId('settings-relays-summary')).toHaveTextContent('default relays');
  });

  it('pre-fills relays stored by an earlier session (or a test)', () => {
    localStorage.setItem('mtgscore.relays', JSON.stringify(['ws://localhost:7777']));
    useSettings.setState(loadSettings());
    renderAt('/settings');
    expect(screen.getByTestId('settings-relays')).toHaveValue('ws://localhost:7777');
    expect(screen.getByTestId('settings-relays-summary')).toHaveTextContent(
      'Using 1 custom relay.',
    );
  });

  it('shows the app version', () => {
    renderAt('/settings');
    expect(
      within(screen.getByTestId('app-version')).getByText('Version 0.0.0-test'),
    ).toBeInTheDocument();
  });
});

describe('game flow', () => {
  it('sets up a game, batches taps into one change and undoes it', async () => {
    renderAt('/new');
    fireEvent.click(screen.getByTestId('setup-count-2'));
    fireEvent.click(screen.getByTestId('setup-life-20'));
    fireEvent.change(screen.getByTestId('setup-seat-1-name'), { target: { value: 'Anna' } });
    fireEvent.click(screen.getByTestId('setup-start'));
    expect(await screen.findByTestId('game-screen')).toBeInTheDocument();
    expect(screen.getByTestId('seat-1-name')).toHaveTextContent('Anna');
    const minus = screen.getByTestId('seat-1-minus');
    // Keyboard activation (click with detail 0) is one tap each.
    fireEvent.click(minus, { detail: 0 });
    fireEvent.click(minus, { detail: 0 });
    expect(screen.getByTestId('seat-1-life')).toHaveTextContent('18');
    expect(screen.getByTestId('seat-1-pending')).toHaveTextContent('\u22122');
    // Real timers: fake-indexeddb runs on them. The batch commits after the 1.2 s pause.
    await waitFor(() => expect(screen.queryByTestId('seat-1-pending')).not.toBeInTheDocument(), {
      timeout: 3000,
    });
    expect(useGame.getState().events.filter((e) => e.type === 'life/changed')).toHaveLength(1);
    fireEvent.click(screen.getByTestId('game-undo'));
    expect(screen.getByTestId('seat-1-life')).toHaveTextContent('20');
    expect(screen.getByTestId('game-undo')).toBeDisabled();
    await useGame.getState().whenSaved();
  });
});
