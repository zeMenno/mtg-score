/**
 * Rooms: creating and joining (by number, link/QR target, display), the lobby (seat claims and
 * conflicts, seat order, first player, settings), lock, kick, number collisions and join failure.
 */
import { app, expect, test } from './fixtures';
import {
  claimSeat,
  closeAll,
  createRoom,
  expectClean,
  expectConnected,
  joinDisplay,
  joinRoom,
  openDevice,
  screen,
  setSeats,
  startGame,
  type Device,
} from './room';

let devices: Device[] = [];
test.afterEach(async () => {
  await closeAll(devices);
  devices = [];
});

async function open(
  browser: Parameters<typeof openDevice>[0],
  baseURL: string | undefined,
  options: Parameters<typeof openDevice>[2],
): Promise<Device> {
  const device = await openDevice(browser, baseURL as string, options);
  devices.push(device);
  return device;
}

test('create a room, join by number and as display; the lobby shows everyone', async ({
  browser,
  baseURL,
}) => {
  const host = await open(browser, baseURL, { id: 'a1-host', name: 'Menno' });
  const anna = await open(browser, baseURL, { id: 'a2-anna', name: 'Anna' });
  const tv = await open(browser, baseURL, { id: 'a9-tv', kind: 'tv' });
  const room = await createRoom(host);
  expect(room).toMatch(/^\d{6}$/);
  await expect(host.page.getByTestId('lobby-seat-1')).toHaveAttribute('data-device', 'a1-host');
  await expect(host.page.getByTestId('lobby-seat-1-name')).toContainText('Menno');
  // The QR code opens <origin><base>r/<number>.
  const url = new URL(app(`r/${room}`), baseURL).toString();
  await expect(host.page.getByTestId('room-qr')).toHaveAttribute('data-value', url);
  await expect(host.page.getByTestId('room-link')).toHaveText(url);

  await joinRoom(anna, room);
  await expect(screen(anna)).toHaveAttribute('data-host', 'false');
  await expect(anna.page.getByTestId('lobby-waiting')).toBeVisible();
  await claimSeat(anna, 2);
  await expect(host.page.getByTestId('lobby-seat-2-name')).toContainText('Anna');

  await joinDisplay(tv, room);
  await expect(screen(tv)).toHaveAttribute('data-role', 'display');
  const hostDevices = host.page.getByTestId('lobby-device');
  await expect(hostDevices).toHaveCount(3);
  await expect(host.page.locator('[data-testid="lobby-device"][data-id="a9-tv"]')).toHaveAttribute(
    'data-role',
    'display',
  );
  await expect(
    host.page.locator('[data-testid="lobby-device"][data-connected="true"]'),
  ).toHaveCount(3);
  // A display has no seat to claim.
  await expect(tv.page.getByTestId('lobby-seat-3-claim')).toHaveCount(0);

  // The profile sets the seat's name and commander.
  await anna.page.getByTestId('lobby-profile-name').fill('Annie');
  await anna.page.getByTestId('lobby-profile-commander').fill('Krenko');
  await anna.page.getByTestId('lobby-profile-save').click();
  await expect(host.page.getByTestId('lobby-seat-2-name')).toContainText('Annie');
  await expect(host.page.getByTestId('lobby-seat-2-commander')).toHaveText('Krenko');
  expectClean([host, anna, tv]);
});

test('join by the room link (QR target) and the name form on a fresh device', async ({
  browser,
  baseURL,
}) => {
  const host = await open(browser, baseURL, { id: 'b1-host', name: 'Menno' });
  const fresh = await open(browser, baseURL, { id: 'b2-fresh' });
  const room = await createRoom(host);
  // Opened from the camera app: a first visit to the deep link.
  await fresh.page.goto(app(`r/${room}`));
  await expect(fresh.page.getByTestId('room-name-form')).toBeVisible();
  await expect(fresh.page.getByTestId('room-number')).toHaveText(room);
  await expect(fresh.page.getByTestId('room-join-player')).toBeDisabled();
  await fresh.page.getByTestId('room-name-input').fill('Kim');
  await fresh.page.getByTestId('room-join-player').click();
  await expectConnected(fresh);
  await expect(host.page.locator('[data-testid="lobby-device"][data-id="b2-fresh"]')).toContainText(
    'Kim',
  );
  // The name is remembered for next time.
  expect(await fresh.page.evaluate(() => localStorage.getItem('mtgscore.playerName'))).toBe('Kim');
});

test('seat claims: one device per seat, conflicts refused, leaving frees it', async ({
  browser,
  baseURL,
}) => {
  const host = await open(browser, baseURL, { id: 'c1-host', name: 'Menno' });
  const anna = await open(browser, baseURL, { id: 'c2-anna', name: 'Anna' });
  const bas = await open(browser, baseURL, { id: 'c3-bas', name: 'Bas' });
  const room = await createRoom(host);
  await joinRoom(anna, room);
  await joinRoom(bas, room);
  // Both tap seat 3 at the same moment: exactly one gets it. Grab both buttons first and click
  // them directly, so a loser whose button already vanished (the winner's claim arrived first)
  // doesn't wait for it forever.
  const buttons = await Promise.all(
    [anna, bas].map((d) => d.page.getByTestId('lobby-seat-3-claim').elementHandle()),
  );
  await Promise.all(buttons.map((b) => b.evaluate((el: HTMLElement) => el.click())));
  const seat3 = host.page.getByTestId('lobby-seat-3');
  await expect(seat3).toHaveAttribute('data-claimed', 'true');
  const winner = await seat3.getAttribute('data-device');
  const loser = winner === 'c2-anna' ? bas : anna;
  await expect(loser.page.getByTestId('lobby-seat-3')).toHaveAttribute('data-device', winner ?? '');
  await expect(loser.page.getByTestId('lobby-seat-3-claim')).toHaveCount(0);
  const notices = loser.page.getByTestId('room-notice');
  if ((await notices.count()) > 0)
    await expect(notices.first()).toHaveAttribute('data-reason', 'seatTaken');
  // The loser takes another seat; the host's own seat can't be taken.
  await expect(loser.page.getByTestId('lobby-seat-1-claim')).toHaveCount(0);
  await claimSeat(loser, 4);
  // Leaving a seat frees it for others.
  await loser.page.getByTestId('lobby-seat-4-leave').click();
  await expect(host.page.getByTestId('lobby-seat-4')).toHaveAttribute('data-claimed', 'false');
  expectClean([host, anna, bas]);
});

test('the host orders seats (buttons and drag), picks the first player and settings reach everyone', async ({
  browser,
  baseURL,
}) => {
  const host = await open(browser, baseURL, { id: 'd1-host', name: 'Menno' });
  const anna = await open(browser, baseURL, { id: 'd2-anna', name: 'Anna' });
  const room = await createRoom(host);
  await setSeats(host, 3);
  await joinRoom(anna, room);
  await claimSeat(anna, 2);
  const keys = async (d: Device) =>
    d.page
      .getByTestId('lobby-seats')
      .locator('li')
      .evaluateAll((rows) => rows.map((r) => r.getAttribute('data-key')));
  await expect.poll(() => keys(anna)).toEqual(['s1', 's2', 's3']);
  // Guests can't reorder.
  await expect(anna.page.getByTestId('lobby-seat-1-down')).toHaveCount(0);
  await host.page.getByTestId('lobby-seat-1-down').click();
  await expect.poll(() => keys(anna)).toEqual(['s2', 's1', 's3']);
  await expect(anna.page.getByTestId('lobby-seat-1')).toHaveAttribute('data-device', 'd2-anna');
  await host.page.getByTestId('lobby-seat-3-up').click();
  await expect.poll(() => keys(anna)).toEqual(['s2', 's3', 's1']);
  // Drag the host's seat back to the top.
  const handle = host.page.getByTestId('lobby-seat-3-handle');
  const top = await host.page.getByTestId('lobby-seat-1').boundingBox();
  const box = await handle.boundingBox();
  if (box === null || top === null) throw new Error('no layout');
  await host.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await host.page.mouse.down();
  await host.page.mouse.move(box.x + box.width / 2, top.y + 2, { steps: 8 });
  await host.page.mouse.up();
  await expect.poll(() => keys(anna)).toEqual(['s1', 's2', 's3']);

  // First player: chosen fairly at random, or set by hand.
  await host.page.getByTestId('lobby-pick-first').click();
  await expect(host.page.locator('[data-testid^="lobby-seat-"][data-first="true"]')).toHaveCount(1);
  // The random pick may already be seat 2 (its button is then disabled): move it away first.
  if ((await host.page.getByTestId('lobby-seat-2').getAttribute('data-first')) === 'true') {
    await host.page.getByTestId('lobby-seat-1-first').click();
    await expect(host.page.getByTestId('lobby-seat-1')).toHaveAttribute('data-first', 'true');
  }
  await host.page.getByTestId('lobby-seat-2-first').click();
  await expect(anna.page.getByTestId('lobby-seat-2')).toHaveAttribute('data-first', 'true');
  await expect(anna.page.getByTestId('lobby-seat-2-first-badge')).toBeVisible();
  await host.page.getByTestId('lobby-life-30').click();
  await host.page.getByTestId('lobby-mode-trusted').click();
  await startGame(host, [host, anna]);
  // Anna (seat 2) goes first, everyone has 30 life.
  await expect(anna.page.getByTestId('turn-status')).toHaveAttribute('data-mine', 'true');
  await expect(anna.page.getByTestId('own-life')).toHaveText('30');
  await expect(anna.page.getByTestId('next-turn')).toBeEnabled();
  await expect(host.page.getByTestId('next-turn')).toBeDisabled();
  expectClean([host, anna]);
});

test('a locked room refuses new devices but lets known ones back in; kicked devices stay out', async ({
  browser,
  baseURL,
}) => {
  const host = await open(browser, baseURL, { id: 'e1-host', name: 'Menno' });
  const anna = await open(browser, baseURL, { id: 'e2-anna', name: 'Anna' });
  const bas = await open(browser, baseURL, { id: 'e3-bas', name: 'Bas' });
  const late = await open(browser, baseURL, { id: 'e4-late', name: 'Late' });
  const room = await createRoom(host);
  await joinRoom(anna, room);
  await joinRoom(bas, room);
  await claimSeat(bas, 3);
  await host.page.getByTestId('room-lock').click();
  await expect(host.page.getByTestId('room-lock')).toHaveAttribute('data-locked', 'true');
  await late.page.getByTestId('home-join-input').fill(room);
  await late.page.getByTestId('home-join-submit').click();
  await expect(late.page.getByTestId('room-denied')).toHaveAttribute('data-reason', 'locked');
  // A known device reloads and is let back in.
  await anna.page.reload();
  await expectConnected(anna);
  // Kick Bas: he is removed, his seat is free again, and he can't come back.
  await host.page
    .locator('[data-testid="lobby-device"][data-id="e3-bas"]')
    .getByTestId('lobby-device-kick')
    .click();
  await host.page.getByTestId('lobby-device-kick-confirm').click();
  await expect(bas.page.getByTestId('room-denied')).toHaveAttribute('data-reason', 'kicked');
  await expect(host.page.getByTestId('lobby-seat-3')).toHaveAttribute('data-claimed', 'false');
  await expect(anna.page.locator('[data-testid="lobby-device"][data-id="e3-bas"]')).toHaveCount(0);
  await host.page.getByTestId('room-lock').click();
  await bas.page.goto(app());
  await bas.page.getByTestId('home-join-input').fill(room);
  await bas.page.getByTestId('home-join-submit').click();
  await expect(bas.page.getByTestId('room-denied')).toHaveAttribute('data-reason', 'kicked');
  expectClean([host, anna]);
});

test('a taken room number makes the creator pick another one', async ({ browser, baseURL }) => {
  const taken = String(100000 + (Date.now() % 800000));
  const first = await open(browser, baseURL, { id: 'f1-host', name: 'One', roomNumbers: [taken] });
  const second = await open(browser, baseURL, { id: 'f2-host', name: 'Two', roomNumbers: [taken] });
  expect(await createRoom(first)).toBe(taken);
  const other = await createRoom(second);
  expect(other).not.toBe(taken);
  await expect(first.page.getByTestId('lobby-device')).toHaveCount(1);
  await expect(second.page.getByTestId('lobby-device')).toHaveCount(1);
});

test('joining a room nobody hosts says to join via the shared screen; retry works once it exists', async ({
  browser,
  baseURL,
}) => {
  const number = String(100000 + ((Date.now() + 4242) % 800000));
  const guest = await open(browser, baseURL, { id: 'g2-guest', name: 'Anna' });
  await guest.page.getByTestId('home-join-input').fill(number);
  await guest.page.getByTestId('home-join-submit').click();
  await expect(guest.page.getByTestId('room-joining')).toBeVisible();
  await expect(guest.page.getByTestId('room-join-failed')).toBeVisible({ timeout: 15_000 });
  await expect(guest.page.getByTestId('room-join-failed')).toContainText('shared screen');
  await guest.page.getByTestId('room-retry').click();
  await expect(guest.page.getByTestId('room-joining')).toBeVisible();
  const host = await open(browser, baseURL, {
    id: 'g1-host',
    name: 'Menno',
    roomNumbers: [number],
  });
  // The waiting guest does not block the number, and gets in as soon as the room exists.
  expect(await createRoom(host)).toBe(number);
  await expectConnected(guest);
  await expect(host.page.getByTestId('lobby-device')).toHaveCount(2);
});

test('the lobby in Dutch', async ({ browser, baseURL }) => {
  const host = await open(browser, baseURL, { id: 'h1-host', name: 'Menno', locale: 'nl-NL' });
  await createRoom(host);
  await expect(host.page.getByTestId('lobby-start')).toHaveText('Spel starten');
  await expect(host.page.getByTestId('lobby-seat-2-name')).toHaveText('Vrije plaats');
  await expect(host.page.getByTestId('lobby-mode-ownSeat')).toHaveText('Eigen plaats');
  await expect(host.page.getByTestId('screen-title')).toContainText('Kamer');
  expectClean([host]);
});
