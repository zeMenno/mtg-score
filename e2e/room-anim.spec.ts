/**
 * P4 animations across devices in a room: commander damage (slash + vibration on the defender's
 * phone), the turn handoff, defeats and the victory on every device, vibration settings, and
 * "exactly once per device" across a reconnect catch-up and a reload.
 *
 * Every device runs on a real clock, so short effects are checked through the persistent
 * `anim-stats` counters (how many moments of each kind played) rather than by catching them.
 */
import { expect, test } from './fixtures';
import {
  closeAll,
  expectClean,
  expectSynced,
  openDevice,
  ownLife,
  startedRoom,
  tapOwn,
  type Device,
} from './room';

let devices: Device[] = [];
test.afterEach(async () => {
  await closeAll(devices);
  devices = [];
});

type Browser = Parameters<typeof openDevice>[0];

/** Records navigator.vibrate calls in window.__vibrations (from the next page load on). */
async function recordVibrations(d: Device, enabled = true): Promise<void> {
  await d.context.addInitScript((on: boolean) => {
    const w = window as Window & { __vibrations?: number[][] };
    w.__vibrations = [];
    Object.defineProperty(Navigator.prototype, 'vibrate', {
      configurable: true,
      value: (pattern: number | number[]) => {
        w.__vibrations?.push(Array.isArray(pattern) ? pattern : [pattern]);
        return true;
      },
    });
    if (!on) localStorage.setItem('mtgscore.vibration', '0');
  }, enabled);
  await d.page.reload();
  await expect(d.page.getByTestId('home-screen')).toBeVisible();
}

const vibrations = (d: Device) =>
  d.page.evaluate(() => (window as Window & { __vibrations?: number[][] }).__vibrations ?? []);

const stats = (d: Device) => d.page.getByTestId('anim-stats');

async function table(
  browser: Browser,
  baseURL: string | undefined,
  prefix: string,
  names: string[],
  options: { tv?: boolean; quiet?: string[] } = {},
) {
  const phones: Device[] = [];
  for (const [i, name] of names.entries()) {
    const d = await openDevice(browser, baseURL as string, {
      id: `${prefix}${i + 1}-${name.toLowerCase()}`,
      name,
    });
    await recordVibrations(d, !(options.quiet ?? []).includes(name));
    phones.push(d);
  }
  const tv =
    options.tv === true
      ? await openDevice(browser, baseURL as string, { id: `${prefix}9-tv`, kind: 'tv' })
      : null;
  if (tv !== null) await recordVibrations(tv);
  devices.push(...phones, ...(tv === null ? [] : [tv]));
  const [host, ...guests] = phones as [Device, ...Device[]];
  const room = await startedRoom(host, guests, tv === null ? [] : [tv]);
  for (const p of phones) await expect(p.page.getByTestId('phone-view')).toBeVisible();
  return { host, guests, tv, room, all: [...phones, ...(tv === null ? [] : [tv])] };
}

async function attack(attacker: Device, targets: Record<number, number>) {
  await attacker.page.getByTestId('actions-open').click();
  await expect(attacker.page.getByTestId('seat-panel')).toBeVisible();
  for (const [target, amount] of Object.entries(targets))
    for (let i = 0; i < amount; i++)
      await attacker.page.getByTestId(`panel-attack-${target}-plus`).click();
  await attacker.page.getByTestId('panel-apply').click();
  await attacker.page.keyboard.press('Escape');
  await expect(attacker.page.getByRole('dialog')).toHaveCount(0);
}

/** Drops a phone's own life to 0 (−10 per PageDown) and confirms the knockout. */
async function dropOut(d: Device, seat: number) {
  await d.page.getByTestId('own-minus').focus();
  for (let i = 0; i < 4; i++) await d.page.keyboard.press('PageDown');
  await expect(ownLife(d)).toHaveText('0');
  await expect(d.page.getByTestId(`seat-${seat}-ko-prompt`)).toBeVisible({ timeout: 5000 });
  await d.page.getByTestId(`seat-${seat}-ko-yes`).click();
}

test('commander damage: the defender slashes and vibrates, everyone else plays it once, quietly', async ({
  browser,
  baseURL,
}) => {
  const { host, guests, tv, all } = await table(browser, baseURL, 'va', ['Menno', 'Anna', 'Bas'], {
    tv: true,
    quiet: ['Menno'],
  });
  const [anna, bas] = guests as [Device, Device];
  const display = tv as Device;
  await attack(anna, { 1: 4, 3: 5 });
  await expectSynced(all);
  for (const d of all) {
    await expect(stats(d)).toHaveAttribute('data-commander', '2');
    await expect(stats(d)).toHaveAttribute('data-life', '2');
  }
  // Bas (vibration on) buzzes once for the hit and once for the damage.
  await expect.poll(() => vibrations(bas)).toEqual([[60, 40, 120], [60]]);
  // Menno turned vibration off; Anna and the TV were not hit.
  expect(await vibrations(host)).toEqual([]);
  expect(await vibrations(anna)).toEqual([]);
  expect(await vibrations(display)).toEqual([]);
  expectClean(all);
});

test('the turn passes: banner and glow on the next phone, a marker on the others', async ({
  browser,
  baseURL,
}) => {
  const { host, guests, tv, all } = await table(browser, baseURL, 'vb', ['Menno', 'Anna', 'Bas'], {
    tv: true,
  });
  const [anna, bas] = guests as [Device, Device];
  await host.page.getByTestId('next-turn').click();
  await expect(anna.page.getByTestId('turn-banner')).toBeAttached();
  await expect(anna.page.getByTestId('turn-banner')).toHaveText('Your turn');
  await expectSynced(all);
  for (const d of all) await expect(stats(d)).toHaveAttribute('data-turn', '1');
  await expect.poll(() => vibrations(anna)).toEqual([[40, 60, 40]]);
  expect(await vibrations(bas)).toEqual([]);
  expect(await vibrations(host)).toEqual([]);
  // Only the next player gets the banner; it goes away by itself.
  await expect(bas.page.getByTestId('turn-banner')).toHaveCount(0);
  await expect((tv as Device).page.getByTestId('turn-banner')).toHaveCount(0);
  await expect(anna.page.getByTestId('turn-banner')).toHaveCount(0, { timeout: 5000 });
  expectClean(all);
});

test('a defeat plays on the own phone, then spectator mode; the victory everywhere', async ({
  browser,
  baseURL,
}) => {
  const { host, guests, tv, all } = await table(browser, baseURL, 'vc', ['Menno', 'Anna'], {
    tv: true,
  });
  const [anna] = guests as [Device];
  const display = tv as Device;
  // Record which view Anna's phone shows over time.
  await anna.page.evaluate(() => {
    const w = window as Window & { __views?: string[] };
    w.__views = [];
    let last = '';
    new MutationObserver(() => {
      const view = document.querySelector('[data-testid="spectator-view"]')
        ? 'spectator'
        : document.querySelector('[data-testid="phone-view"]')
          ? 'phone'
          : 'other';
      if (view !== last) w.__views?.push(view);
      last = view;
    }).observe(document.body, { subtree: true, childList: true });
  });
  await dropOut(anna, 2);
  // Anna sees her own defeat first (still the phone view), then becomes a spectator.
  await expect(anna.page.getByTestId('own-defeat')).toHaveAttribute('data-cause', 'life');
  await expect(anna.page.getByTestId('phone-view')).toBeVisible();
  await expect(anna.page.getByTestId('spectator-view')).toBeVisible({ timeout: 5000 });
  await expect(anna.page.getByTestId('own-defeat')).toHaveCount(0);
  // Straight from the phone view to spectator mode: no flicker on the unconfirmed knockout.
  const views = await anna.page.evaluate(
    () => (window as Window & { __views?: string[] }).__views ?? [],
  );
  expect(views.filter((v) => v !== 'other')).toEqual(['phone', 'spectator']);
  // The others saw it on her tile.
  await expect(stats(host)).toHaveAttribute('data-defeat', '1');
  await expect(stats(display)).toHaveAttribute('data-defeat', '1');
  await expect.poll(() => vibrations(anna)).toContainEqual([200, 80, 200, 80, 400]);

  await host.page.getByTestId('ko-end-yes').click();
  // The winner celebrates; the TV too; Anna gets the banner.
  await expect(host.page.getByTestId('victory')).toContainText('Menno wins on turn 1');
  await expect(display.page.getByTestId('victory')).toHaveAttribute('data-winner', '1');
  await expect(anna.page.getByTestId('victory-banner')).toHaveText('Menno wins on turn 1');
  await expect(anna.page.getByTestId('victory')).toHaveCount(0);
  for (const d of all) await expect(stats(d)).toHaveAttribute('data-victory', '1');
  await expectSynced(all);
  expectClean(all);
});

test('exactly once per device: a catch-up after being offline and a reload replay nothing', async ({
  browser,
  baseURL,
}) => {
  const { host, guests, all } = await table(browser, baseURL, 'vd', ['Menno', 'Anna', 'Bas']);
  const [anna, bas] = guests as [Device, Device];
  await bas.context.setOffline(true);
  await expect(bas.page.getByTestId('room-reconnecting')).toBeVisible();
  // While Bas is away: damage and a knockout.
  await tapOwn(host, 'minus', 3);
  await anna.page.getByTestId('actions-open').click();
  await anna.page.getByTestId('panel-concede').click();
  await anna.page.getByTestId('panel-concede-yes').click();
  await expect(anna.page.getByTestId('own-defeat')).toHaveAttribute('data-cause', 'concede');
  await expect(stats(host)).toHaveAttribute('data-defeat', '1');
  await expect(stats(host)).toHaveAttribute('data-life', '1');

  await bas.context.setOffline(false);
  await expect(bas.page.getByTestId('room-reconnecting')).toHaveCount(0, { timeout: 20_000 });
  await expectSynced(all);
  await expect(bas.page.getByTestId('opponent-2')).toHaveAttribute('data-out', 'true');
  // Bas caught up straight to the result: nothing played.
  await expect(stats(bas)).not.toHaveAttribute('data-defeat');
  await expect(stats(bas)).not.toHaveAttribute('data-life');
  await expect(bas.page.getByTestId('opponent-2-defeat')).toHaveCount(0);

  // Live again: the next change plays once on every device.
  await tapOwn(host, 'minus', 1);
  await expectSynced(all);
  await expect(stats(bas)).toHaveAttribute('data-life', '1');
  await expect(stats(host)).toHaveAttribute('data-life', '2');

  // A reload starts from the stored log: nothing replays.
  await host.page.reload();
  await expect(host.page.getByTestId('phone-view')).toBeVisible({ timeout: 20_000 });
  await expect(host.page.getByTestId('opponent-2')).toHaveAttribute('data-out', 'true');
  await expect(stats(host)).not.toHaveAttribute('data-defeat');
  await expect(stats(host)).not.toHaveAttribute('data-life');
  await expectSynced(all);
  expectClean(all);
});
