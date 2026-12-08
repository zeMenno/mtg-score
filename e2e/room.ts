/**
 * Helpers for multi-device room tests: every device is its own browser context (its own
 * IndexedDB, localStorage and device id), all signalling through the local Nostr relay
 * (e2e/servers/nostr-relay.mjs) with real Trystero and real WebRTC between the contexts.
 */
import {
  devices as profiles,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';
import { RELAY_PORT } from '../playwright.config';
import { app, expect, type ConsoleLog } from './fixtures';

export const RELAY = `ws://localhost:${RELAY_PORT}`;

export type DeviceKind = 'phone' | 'tablet' | 'tv';

export type Device = {
  id: string;
  name: string;
  context: BrowserContext;
  page: Page;
  /** Console errors and warnings, plus uncaught page errors. */
  log: ConsoleLog[];
  errors: Error[];
};

export type DeviceOptions = {
  /** Stable device id (lower ids win host elections on ties). */
  id: string;
  /** Player name (skips the name form); omit for a fresh device. */
  name?: string;
  kind?: DeviceKind;
  locale?: string;
  /** Room numbers the device uses first when it creates a room (test seam). */
  roomNumbers?: string[];
};

const KIND = {
  phone: profiles['Pixel 7'],
  tablet: { ...profiles['Galaxy Tab S4 landscape'] },
  tv: { ...profiles['Desktop Chrome'], viewport: { width: 1600, height: 900 } },
} as const;

/** Opens a device (browser context) pointed at the local relay, on the home screen. */
export async function openDevice(
  browser: Browser,
  baseURL: string,
  options: DeviceOptions,
): Promise<Device> {
  const kind = options.kind ?? 'phone';
  const context = await browser.newContext({
    ...KIND[kind],
    baseURL,
    serviceWorkers: 'allow',
    ...(options.locale === undefined ? {} : { locale: options.locale }),
  });
  const seed = {
    'mtgscore.relays': JSON.stringify([RELAY]),
    'mtgscore.deviceId': options.id,
    ...(options.name === undefined ? {} : { 'mtgscore.playerName': options.name }),
    ...(options.roomNumbers === undefined
      ? {}
      : { 'mtgscore.roomNumbers': JSON.stringify(options.roomNumbers) }),
  };
  await context.addInitScript((values: Record<string, string>) => {
    // Seed once per context: a reload must not undo what the app consumed or changed.
    if (localStorage.getItem('e2e.seeded') !== null) return;
    for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value);
    localStorage.setItem('e2e.seeded', '1');
  }, seed);
  const page = await context.newPage();
  const log: ConsoleLog[] = [];
  const errors: Error[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') {
      log.push({ type: m.type(), text: m.text(), url: m.location().url });
    }
  });
  page.on('pageerror', (e) => errors.push(e));
  await page.goto(app());
  await expect(page.getByTestId('home-screen')).toBeVisible();
  return { id: options.id, name: options.name ?? '', context, page, log, errors };
}

export function screen(device: Device): Locator {
  return device.page.getByTestId('room-screen');
}

/** Creates a room from the home screen; resolves to its number once this device hosts it. */
export async function createRoom(host: Device): Promise<string> {
  await host.page.getByTestId('home-create-room').click();
  await expect(screen(host)).toHaveAttribute('data-host', 'true', { timeout: 20_000 });
  await expect(host.page).toHaveURL(/\/r\/\d{6}$/);
  await expect(host.page.getByTestId('lobby')).toBeVisible();
  const room = await host.page.getByTestId('room-number').first().textContent();
  return (room ?? '').trim();
}

/** Joins by typing the number on the home screen (as a player). */
export async function joinRoom(device: Device, room: string): Promise<void> {
  await device.page.goto(app());
  await device.page.getByTestId('home-join-input').fill(room);
  await device.page.getByTestId('home-join-submit').click();
  await expectConnected(device);
}

/** Joins as the TV display (in-app navigation to `/r/<n>?display`). */
export async function joinDisplay(device: Device, room: string): Promise<void> {
  await device.page.goto(app());
  await device.page.evaluate(
    (path) => {
      history.pushState(null, '', path);
      dispatchEvent(new PopStateEvent('popstate'));
    },
    app(`r/${room}?display`),
  );
  await expectConnected(device);
}

export async function expectConnected(device: Device): Promise<void> {
  await expect(screen(device)).toHaveAttribute('data-status', 'connected', { timeout: 20_000 });
}

export async function claimSeat(device: Device, n: number): Promise<void> {
  await device.page.getByTestId(`lobby-seat-${n}-claim`).click();
  await expect(device.page.getByTestId(`lobby-seat-${n}`)).toHaveAttribute(
    'data-device',
    device.id,
  );
}

/** Sets the number of seats in the lobby (host). */
export async function setSeats(host: Device, count: number): Promise<void> {
  const counter = host.page.getByTestId('lobby-seat-count');
  for (let i = 0; i < 8; i++) {
    const now = Number(await counter.textContent());
    if (now === count) return;
    await host.page
      .getByTestId(now < count ? 'lobby-seat-count-plus' : 'lobby-seat-count-minus')
      .click();
    await expect(counter).not.toHaveText(String(now));
  }
}

export async function startGame(host: Device, everyone: readonly Device[]): Promise<void> {
  await host.page.getByTestId('lobby-start').click();
  for (const d of everyone) await expect(screen(d)).toHaveAttribute('data-game', 'playing');
}

/**
 * A started room: `host` creates it, `players` join and take seats 2…n in order, `displays` join
 * as TV views. Seat 1 is the host's.
 */
export async function startedRoom(
  host: Device,
  players: readonly Device[],
  displays: readonly Device[] = [],
): Promise<string> {
  const room = await createRoom(host);
  await setSeats(host, players.length + 1);
  for (const [i, p] of players.entries()) {
    await joinRoom(p, room);
    await claimSeat(p, i + 2);
  }
  for (const d of displays) await joinDisplay(d, room);
  await startGame(host, [host, ...players, ...displays]);
  return room;
}

/** Every device has the same confirmed log (hash) and nothing pending; returns the hash. */
export async function expectSynced(devices: readonly Device[], seq?: number): Promise<string> {
  let hash = '';
  await expect
    .poll(
      async () => {
        const values = await Promise.all(
          devices.map(async (d) => ({
            hash: await screen(d).getAttribute('data-hash'),
            pending: await screen(d).getAttribute('data-pending'),
            seq: await screen(d).getAttribute('data-seq'),
          })),
        );
        hash = values[0]?.hash ?? '';
        const same = values.every((v) => v.hash === hash && v.pending === '0');
        return same && (seq === undefined || values[0]?.seq === String(seq));
      },
      { timeout: 20_000 },
    )
    .toBe(true);
  return hash;
}

export async function seqOf(device: Device): Promise<number> {
  return Number(await screen(device).getAttribute('data-seq'));
}

/** Own life on a phone. */
export function ownLife(device: Device): Locator {
  return device.page.getByTestId('own-life');
}

/** An opponent's life on a phone's strip. */
export function opponentLife(device: Device, seat: number): Locator {
  return device.page.getByTestId(`opponent-${seat}-life`);
}

/** Taps own − / + `times` times and waits until the batch was sent and confirmed. */
export async function tapOwn(device: Device, zone: 'plus' | 'minus', times = 1): Promise<void> {
  for (let i = 0; i < times; i++) await device.page.getByTestId(`own-${zone}`).click();
  await expect(device.page.getByTestId('own-pending')).toHaveCount(0, { timeout: 5000 });
  await expect(screen(device)).toHaveAttribute('data-pending', '0');
}

/** No console errors and no uncaught exceptions on any device. */
export function expectClean(devices: readonly Device[]): void {
  for (const d of devices) {
    expect(d.errors, `uncaught errors on ${d.id}`).toEqual([]);
    expect(
      d.log.filter((l) => l.type === 'error'),
      `console errors on ${d.id}`,
    ).toEqual([]);
  }
}

export async function closeAll(devices: readonly Device[]): Promise<void> {
  await Promise.all(devices.map((d) => d.context.close().catch(() => undefined)));
}
