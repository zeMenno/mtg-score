/**
 * Rooms in play: own-seat permissions (UI and a forged/stale intent), host fixes, commander
 * damage dealt to several opponents with defender undo, table actions, turn passing, spectator
 * mode, the end of the game, the TV display, reconnecting and catching up.
 */
import { expect, test } from './fixtures';
import {
  closeAll,
  expectClean,
  expectSynced,
  openDevice,
  opponentLife,
  ownLife,
  screen,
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

async function table(
  browser: Browser,
  baseURL: string | undefined,
  prefix: string,
  names: string[],
  options: { tv?: boolean; locale?: string } = {},
) {
  const phones: Device[] = [];
  for (const [i, name] of names.entries()) {
    phones.push(
      await openDevice(browser, baseURL as string, {
        id: `${prefix}${i + 1}-${name.toLowerCase()}`,
        name,
        ...(i === 0 && options.locale !== undefined ? { locale: options.locale } : {}),
      }),
    );
  }
  const tv =
    options.tv === true
      ? await openDevice(browser, baseURL as string, { id: `${prefix}9-tv`, kind: 'tv' })
      : null;
  devices.push(...phones, ...(tv === null ? [] : [tv]));
  const [host, ...guests] = phones as [Device, ...Device[]];
  const room = await startedRoom(host, guests, tv === null ? [] : [tv]);
  for (const p of phones) await expect(p.page.getByTestId('phone-view')).toBeVisible();
  return { host, guests, tv, room, all: [...phones, ...(tv === null ? [] : [tv])] };
}

async function openActions(d: Device, tab?: 'attack' | 'counters' | 'tokens' | 'more') {
  await d.page.getByTestId('actions-open').click();
  await expect(d.page.getByTestId('seat-panel')).toBeVisible();
  if (tab !== undefined) await d.page.getByTestId(`panel-tab-${tab}`).click();
}

async function closeDialog(d: Device) {
  await d.page.keyboard.press('Escape');
  await expect(d.page.getByRole('dialog')).toHaveCount(0);
}

async function openMenu(d: Device) {
  await d.page.getByTestId('phone-menu').click();
  await expect(d.page.getByTestId('room-menu')).toBeVisible();
}

test('own seat is enforced; the host fixes any seat ("changed by host"); a stale intent is refused', async ({
  browser,
  baseURL,
}) => {
  const { host, guests, all } = await table(browser, baseURL, 'p', ['Menno', 'Anna', 'Bas']);
  const [anna] = guests as [Device, Device];

  // A guest sees an opponent's details but can't change them.
  await anna.page.getByTestId('opponent-3').click();
  await expect(anna.page.getByTestId('opponent-sheet')).toBeVisible();
  await expect(anna.page.getByTestId('opponent-sheet-minus')).toHaveCount(0);
  await expect(anna.page.getByTestId('opponent-sheet-fix')).toHaveCount(0);
  await closeDialog(anna);

  // The host fixes Anna's life; everyone sees it and the history says "changed by host".
  await host.page.getByTestId('opponent-2').click();
  await expect(host.page.getByTestId('opponent-sheet-fix')).toHaveText('Fix as host');
  for (let i = 0; i < 3; i++) await host.page.getByTestId('opponent-sheet-minus').click();
  await expect(ownLife(anna)).toHaveText('37');
  await closeDialog(host);
  await anna.page.getByTestId('phone-history').click();
  const last = anna.page.getByTestId('history-entry').first();
  await expect(last).toContainText('Anna lost 3 life');
  await expect(last.getByTestId('history-entry-byhost')).toHaveText('changed by host');
  await expect(last.getByTestId('history-entry-turn')).toContainText('Turn 1');
  await closeDialog(anna);

  // Trusted table: Anna may change Bas — she does it offline …
  await openMenu(host);
  await host.page.getByTestId('room-mode-trusted').click();
  await closeDialog(host);
  await expect(anna.page.getByTestId('opponent-3')).toBeVisible();
  await anna.context.setOffline(true);
  await expect(anna.page.getByTestId('room-reconnecting')).toBeVisible();
  await anna.page.getByTestId('opponent-3').click();
  await anna.page.getByTestId('opponent-sheet-minus').click();
  await anna.page.getByTestId('opponent-sheet-minus').click();
  await expect(anna.page.getByTestId('opponent-sheet-pending')).toHaveCount(0);
  await expect(anna.page.getByTestId('opponent-sheet-life')).toHaveText('38');
  await expect(screen(anna)).toHaveAttribute('data-pending', '1');
  await closeDialog(anna);
  // … while the host switches back to own seat. Her change arrives late and is refused.
  await openMenu(host);
  await host.page.getByTestId('room-mode-ownSeat').click();
  await closeDialog(host);
  await anna.context.setOffline(false);
  await expect(anna.page.getByTestId('room-notice')).toHaveAttribute('data-reason', 'permission');
  await expect(anna.page.getByTestId('room-notice')).toContainText('only change your own seat');
  await expect(opponentLife(anna, 3)).toHaveText('40');
  await expect(opponentLife(host, 3)).toHaveText('40');
  await expectSynced(all);
  // The Next turn button is only for the active player.
  await expect(anna.page.getByTestId('next-turn')).toBeDisabled();
  await expect(host.page.getByTestId('next-turn')).toBeEnabled();
  expectClean(all);
});

test('commander damage to two opponents at once, the defender undoes it; each opponent loses X and drain', async ({
  browser,
  baseURL,
}) => {
  const { host, guests, all } = await table(browser, baseURL, 'q', ['Menno', 'Anna', 'Bas']);
  const [anna, bas] = guests as [Device, Device];
  await openActions(anna);
  for (let i = 0; i < 5; i++) await anna.page.getByTestId('panel-attack-1-plus').click();
  for (let i = 0; i < 7; i++) await anna.page.getByTestId('panel-attack-3-plus').click();
  await anna.page.getByTestId('panel-apply').click();
  await closeDialog(anna);
  await expect(ownLife(host)).toHaveText('35');
  await expect(ownLife(bas)).toHaveText('33');
  await expect(opponentLife(anna, 1)).toHaveText('35');
  // Both defenders get an Undo toast; Bas uses it.
  await expect(host.page.getByTestId('undo-toast')).toHaveAttribute('data-kind', 'damage');
  await expect(bas.page.getByTestId('undo-toast')).toContainText('dealt you 7 commander damage');
  await bas.page.getByTestId('undo-toast-undo').click();
  await expect(ownLife(bas)).toHaveText('40');
  await expect(opponentLife(host, 3)).toHaveText('40');
  await expect(ownLife(host)).toHaveText('35');
  // The toast goes away after 5 seconds by itself.
  await expect(host.page.getByTestId('undo-toast')).toHaveCount(0, { timeout: 8000 });
  await expect(
    host.page.getByTestId('own-chips').getByTestId('seat-1-chip-cmdr-2-0'),
  ).toBeVisible();

  // Each opponent loses 2.
  await openActions(anna);
  await anna.page.getByTestId('action-kind-eachOpponent').click();
  await anna.page.getByTestId('action-amount-plus').click();
  await anna.page.getByTestId('action-do').click();
  await expect(ownLife(host)).toHaveText('33');
  await expect(ownLife(bas)).toHaveText('38');
  // Drain 3 (the amount stays at 2 from before): Anna gains what the others lose.
  await anna.page.getByTestId('action-kind-drain').click();
  await anna.page.getByTestId('action-amount-plus').click();
  await expect(anna.page.getByTestId('action-amount-value')).toHaveText('3');
  await anna.page.getByTestId('action-do').click();
  await closeDialog(anna);
  await expect(ownLife(anna)).toHaveText('46');
  await expect(ownLife(host)).toHaveText('30');
  await expect(ownLife(bas)).toHaveText('35');
  await expectSynced(all);
  expectClean(all);
});

test('turns go round the table: undo, extra turn, skip the eliminated, take over, host passes for a dead phone', async ({
  browser,
  baseURL,
}) => {
  const { host, guests } = await table(browser, baseURL, 'r', ['Menno', 'Anna', 'Bas', 'Kim']);
  const [anna, bas, kim] = guests as [Device, Device, Device];
  const turn = (d: Device) => d.page.getByTestId('turn-status');
  await expect(turn(host)).toHaveAttribute('data-mine', 'true');
  await expect(host.page.getByTestId('turn-timer')).toHaveText(/^\d+:\d\d$/);
  for (const g of guests) await expect(g.page.getByTestId('next-turn')).toBeDisabled();

  // Pass, then undo within 5 s.
  await host.page.getByTestId('next-turn').click();
  await expect(host.page.getByTestId('undo-toast')).toHaveAttribute('data-kind', 'turn');
  await expect(turn(anna)).toHaveAttribute('data-mine', 'true');
  await host.page.getByTestId('undo-toast-undo').click();
  await expect(turn(anna)).toHaveAttribute('data-active', '1');
  await expect(turn(host)).toHaveAttribute('data-turn', '1');

  await host.page.getByTestId('next-turn').click();
  await expect(turn(anna)).toHaveAttribute('data-mine', 'true');
  await expect(anna.page.getByTestId('turn-number')).toHaveText('Turn 2');
  await anna.page.getByTestId('next-turn').click();
  await expect(turn(bas)).toHaveAttribute('data-mine', 'true');
  await expect(turn(kim)).toHaveAttribute('data-turn', '3');

  // Bas concedes during his own turn: Kim (next) takes the turn.
  await openActions(bas);
  await bas.page.getByTestId('panel-concede').click();
  await bas.page.getByTestId('panel-concede-yes').click();
  await expect(bas.page.getByTestId('spectator-view')).toHaveAttribute('data-out', 'true');
  await expect(kim.page.getByTestId('next-turn')).toHaveText('Take the turn');
  await expect(anna.page.getByTestId('next-turn')).toBeDisabled();
  await kim.page.getByTestId('next-turn').click();
  await expect(turn(kim)).toHaveAttribute('data-mine', 'true');
  await expect(turn(kim)).toHaveAttribute('data-turn', '4');
  await kim.page.getByTestId('next-turn').click();

  // Extra turn: Menno keeps the turn, and it counts as a new turn.
  await expect(turn(host)).toHaveAttribute('data-turn', '5');
  await openActions(host, 'more');
  await host.page.getByTestId('action-extra-turn').click();
  await expect(turn(anna)).toHaveAttribute('data-turn', '6');
  await expect(turn(host)).toHaveAttribute('data-mine', 'true');
  await host.page.getByTestId('next-turn').click();
  await anna.page.getByTestId('next-turn').click();
  // Bas is out: Anna passes straight to Kim.
  await expect(turn(kim)).toHaveAttribute('data-mine', 'true');
  await expect(turn(host)).toHaveAttribute('data-turn', '8');

  // Kim's phone dies: the host passes the turn for her.
  await kim.context.close();
  await openMenu(host);
  await host.page.getByTestId('host-pass-turn').click();
  await expect(turn(host)).toHaveAttribute('data-mine', 'true');
  await expect(turn(anna)).toHaveAttribute('data-turn', '9');
  await host.page.getByTestId('phone-history').click();
  const latest = host.page.getByTestId('history-entry').first();
  await expect(latest).toHaveAttribute('data-kind', 'turn');
  await expect(latest).toContainText('Kim passed the turn to Menno (turn 9)');
  await expect(latest.getByTestId('history-entry-byhost')).toBeVisible();
  await closeDialog(host);
  // The bubble lives on: life changes still work for everyone left.
  await tapOwn(anna, 'plus', 2);
  await expectSynced([host, anna, bas]);
  expectClean([host, anna, bas]);
});

test('defeat turns a phone into a spectator; the end shows on every device; the TV is read-only', async ({
  browser,
  baseURL,
}) => {
  const { host, guests, tv, all } = await table(browser, baseURL, 's', ['Menno', 'Anna', 'Bas'], {
    tv: true,
  });
  const [anna, bas] = guests as [Device, Device];
  const display = tv as Device;
  await expect(display.page.getByTestId('display-view')).toBeVisible();
  await expect(display.page.getByTestId('display-seat-2-name')).toHaveText('Anna');
  await expect(display.page.getByTestId('display-view').getByRole('button')).toHaveCount(0);
  await expect(display.page.getByTestId('turn-status')).toHaveAttribute('data-active', '1');

  // Anna takes the monarch: the TV shows it.
  await openActions(anna, 'tokens');
  await anna.page.getByTestId('panel-monarch-take').click();
  await closeDialog(anna);
  await expect(display.page.getByTestId('display-monarch')).toContainText('Anna');

  // Bas drops to 0 and confirms his knockout on his own phone.
  await bas.page.getByTestId('own-minus').focus();
  for (let i = 0; i < 4; i++) await bas.page.keyboard.press('PageDown');
  await expect(ownLife(bas)).toHaveText('0');
  await expect(bas.page.getByTestId('seat-3-ko-prompt')).toBeVisible({ timeout: 5000 });
  await bas.page.getByTestId('seat-3-ko-yes').click();
  await expect(bas.page.getByTestId('spectator-view')).toHaveAttribute('data-out', 'true');
  await expect(bas.page.getByTestId('own-minus')).toHaveCount(0);
  await expect(bas.page.getByTestId('spectator-seat-1-life')).toHaveText('40');
  await expect(display.page.getByTestId('display-seat-3-out')).toBeVisible();
  await expect(host.page.getByTestId('opponent-3')).toHaveAttribute('data-out', 'true');
  await expect(display.page.getByTestId('display-ticker-item').first()).toContainText('Bas is out');
  await expect(bas.page.getByTestId('spectator-ticker-item').first()).toContainText('Bas is out');

  // Anna concedes: Menno is the last one standing and ends the game.
  await openActions(anna);
  await anna.page.getByTestId('panel-concede').click();
  await anna.page.getByTestId('panel-concede-yes').click();
  await expect(host.page.getByTestId('ko-end')).toBeVisible();
  await expect(anna.page.getByTestId('ko-end')).toHaveCount(0);
  await host.page.getByTestId('ko-end-yes').click();
  for (const d of all) {
    await expect(d.page.getByTestId('room-game-over-text')).toHaveText('Menno wins on turn 1');
  }
  await expect(anna.page.getByTestId('room-back-to-lobby')).toHaveCount(0);
  const hash = await expectSynced(all);
  expect(hash).toMatch(/^\d+-[0-9a-f]{8}$/);
  // Another game in the same room.
  await host.page.getByTestId('room-back-to-lobby').click();
  for (const d of all) await expect(d.page.getByTestId('lobby')).toBeVisible();
  expectClean(all);
});

test('reconnecting: offline phones keep playing and catch up; a sleeping phone catches up when it wakes', async ({
  browser,
  baseURL,
}) => {
  const { host, guests, all } = await table(browser, baseURL, 't', ['Menno', 'Anna', 'Bas']);
  const [anna, bas] = guests as [Device, Device];
  await bas.context.setOffline(true);
  await expect(bas.page.getByTestId('room-reconnecting')).toBeVisible();
  await tapOwn(host, 'minus', 2);
  await tapOwn(anna, 'minus', 3);
  // Offline, Bas still plays: his change waits.
  await bas.page.getByTestId('own-minus').click();
  await expect(bas.page.getByTestId('own-pending')).toHaveCount(0, { timeout: 5000 });
  await expect(ownLife(bas)).toHaveText('39');
  await expect(screen(bas)).toHaveAttribute('data-pending', '1');
  await expect(opponentLife(host, 3)).toHaveText('40');
  await bas.context.setOffline(false);
  await expect(bas.page.getByTestId('room-reconnecting')).toHaveCount(0, { timeout: 20_000 });
  await expect(opponentLife(bas, 1)).toHaveText('38');
  await expect(opponentLife(bas, 2)).toHaveText('37');
  await expect(opponentLife(host, 3)).toHaveText('39');
  await expectSynced(all);

  // The phone sleeps (page frozen), changes happen, it wakes up and catches up.
  const cdp = await bas.context.newCDPSession(bas.page);
  await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
  await tapOwn(host, 'minus', 1);
  await tapOwn(anna, 'plus', 4);
  await cdp.send('Page.setWebLifecycleState', { state: 'active' });
  await bas.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(opponentLife(bas, 1)).toHaveText('37');
  await expect(opponentLife(bas, 2)).toHaveText('41');
  await expectSynced(all);
  expectClean(all);
});

test('the phone view in Dutch; a tablet in landscape also shows the whole table', async ({
  browser,
  baseURL,
}) => {
  const host = await openDevice(browser, baseURL as string, {
    id: 'u1-menno',
    name: 'Menno',
    locale: 'nl-NL',
  });
  const kim = await openDevice(browser, baseURL as string, {
    id: 'u2-kim',
    name: 'Kim',
    kind: 'tablet',
  });
  devices.push(host, kim);
  await startedRoom(host, [kim]);
  await expect(host.page.getByTestId('next-turn')).toHaveText('Volgende beurt');
  await expect(host.page.getByTestId('turn-who')).toHaveText('Jouw beurt');
  await expect(host.page.getByTestId('actions-open')).toHaveText('Acties');
  await expect(host.page.getByTestId('phone-table')).toBeHidden();
  await expect(kim.page.getByTestId('phone-table')).toBeVisible();
  await expect(kim.page.getByTestId('phone-table-seat-1-life')).toHaveText('40');
  await expect(kim.page.getByTestId('turn-who')).toHaveText("Menno's turn");
  expectClean([host, kim]);
});
