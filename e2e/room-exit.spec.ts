/**
 * P3 exit criteria: a full 4-phone game plus a TV display, played to the end with turn passing,
 * where (a) a guest's phone dies mid-game and comes back, and (b) the host's phone dies and
 * another phone takes over. Every surviving device ends with the same log (hash and stored log),
 * with no event lost or doubled.
 */
import { expect, test } from './fixtures';
import {
  closeAll,
  expectClean,
  expectConnected,
  expectSameStoredLog,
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

async function pod(browser: Browser, baseURL: string | undefined, prefix: string) {
  const names = ['Menno', 'Anna', 'Bas', 'Kim'];
  const phones: Device[] = [];
  for (const [i, name] of names.entries()) {
    phones.push(
      await openDevice(browser, baseURL as string, {
        id: `${prefix}${i + 1}-${name.toLowerCase()}`,
        name,
      }),
    );
  }
  const tv = await openDevice(browser, baseURL as string, { id: `${prefix}9-tv`, kind: 'tv' });
  devices.push(...phones, tv);
  const [menno, anna, bas, kim] = phones as [Device, Device, Device, Device];
  const room = await startedRoom(menno, [anna, bas, kim], [tv]);
  return { menno, anna, bas, kim, tv, room };
}

async function commanderDamage(attacker: Device, target: number, amount: number) {
  await attacker.page.getByTestId('actions-open').click();
  for (let i = 0; i < amount; i++)
    await attacker.page.getByTestId(`panel-attack-${target}-plus`).click();
  await attacker.page.getByTestId('panel-apply').click();
  await attacker.page.keyboard.press('Escape');
  await expect(attacker.page.getByRole('dialog')).toHaveCount(0);
}

async function concede(d: Device) {
  await d.page.getByTestId('actions-open').click();
  await d.page.getByTestId('panel-concede').click();
  await d.page.getByTestId('panel-concede-yes').click();
  await expect(d.page.getByTestId('spectator-view')).toBeVisible();
}

async function pass(d: Device, nextUp: Device) {
  await d.page.getByTestId('next-turn').click();
  await expect(nextUp.page.getByTestId('turn-status')).toHaveAttribute('data-mine', 'true');
}

async function hostPassFor(host: Device) {
  await host.page.getByTestId('phone-menu').click();
  await host.page.getByTestId('host-pass-turn').click();
}

test('(a) a full game to the end; a guest phone dies mid-game and rejoins', async ({
  browser,
  baseURL,
}) => {
  const { menno, anna, bas, kim, tv, room } = await pod(browser, baseURL, 'x');
  // Turn 1: Menno hits Kim with his commander.
  await commanderDamage(menno, 4, 10);
  await pass(menno, anna);
  // Turn 2: Anna pays 2 life.
  await tapOwn(anna, 'minus', 2);
  await pass(anna, bas);
  // Turn 3: Bas hits Kim too, then his phone dies.
  await commanderDamage(bas, 4, 6);
  await expect(ownLife(kim)).toHaveText('24');
  await bas.context.close();
  await hostPassFor(menno);
  await expect(kim.page.getByTestId('turn-status')).toHaveAttribute('data-mine', 'true');
  // Turn 4: Kim gains 3 while Bas is away.
  await tapOwn(kim, 'plus', 3);
  await pass(kim, menno);

  // Bas comes back on a fresh browser (same device id): he gets his seat and the whole log.
  const back = await openDevice(browser, baseURL as string, { id: 'x3-bas', name: 'Bas' });
  devices.push(back);
  await back.page.getByTestId('home-join-input').fill(room);
  await back.page.getByTestId('home-join-submit').click();
  await expectConnected(back);
  await expect(back.page.getByTestId('phone-view')).toHaveAttribute('data-seat', '3');
  await expect(opponentLife(back, 4)).toHaveText('27');
  await expect(opponentLife(back, 2)).toHaveText('38');
  const players = [menno, anna, back, kim];
  await expectSynced([...players, tv]);

  // Turn 5: Menno's commander deals the 21st point: Kim is out (commander damage).
  await commanderDamage(menno, 4, 11);
  await expect(kim.page.getByTestId('seat-4-ko-prompt')).toHaveAttribute(
    'data-cause',
    'commander',
    { timeout: 5000 },
  );
  await kim.page.getByTestId('seat-4-ko-yes').click();
  await expect(kim.page.getByTestId('spectator-view')).toBeVisible();
  await pass(menno, anna);
  // Turn 6: Anna drains 2 from Menno and Bas (Kim is out: +4) and passes to Bas.
  await anna.page.getByTestId('actions-open').click();
  await anna.page.getByTestId('action-kind-drain').click();
  await anna.page.getByTestId('action-amount-plus').click();
  await anna.page.getByTestId('action-do').click();
  await anna.page.keyboard.press('Escape');
  await pass(anna, back);
  // Turn 7: Bas passes to Menno (Kim is out).
  await pass(back, menno);
  await expect(menno.page.getByTestId('turn-status')).toHaveAttribute('data-turn', '8');
  // Anna and Bas concede: Menno is the last player standing.
  await concede(anna);
  await concede(back);
  await menno.page.getByTestId('ko-end-yes').click();
  for (const d of [...players, tv]) {
    await expect(d.page.getByTestId('room-game-over-text')).toHaveText('Menno wins on turn 8');
  }
  await expect(tv.page.getByTestId('display-seat-1-life')).toHaveText('38');
  await expect(tv.page.getByTestId('display-seat-2-life')).toHaveText('42');
  await expectSynced([...players, tv]);
  const length = await expectSameStoredLog([...players, tv], room);
  expect(length).toBeGreaterThan(20);
  expectClean([menno, anna, back, kim, tv]);
});

test('(b) the host phone dies mid-game: another phone takes over and the game finishes', async ({
  browser,
  baseURL,
}) => {
  const { menno, anna, bas, kim, tv, room } = await pod(browser, baseURL, 'y');
  await tapOwn(menno, 'minus', 3);
  await pass(menno, anna);
  await commanderDamage(anna, 3, 5);
  await expect(ownLife(bas)).toHaveText('35');
  const before = Number(await screen(anna).getAttribute('data-seq'));

  // The host's phone dies. After 6 s of silence the phone with the most events (ties: lowest
  // device id) — Anna — takes over with epoch 2.
  await menno.context.close();
  await expect(screen(anna)).toHaveAttribute('data-host', 'true', { timeout: 20_000 });
  await expect(anna.page.getByTestId('room-notice').first()).toHaveAttribute(
    'data-kind',
    'hostChanged',
  );
  for (const d of [bas, kim, tv]) {
    await expect(screen(d)).toHaveAttribute('data-host-id', 'y2-anna', { timeout: 20_000 });
    await expect(screen(d)).toHaveAttribute('data-epoch', '2');
  }
  // Nothing was lost in the handover.
  expect(Number(await screen(anna).getAttribute('data-seq'))).toBeGreaterThanOrEqual(before);
  await expect(opponentLife(kim, 1)).toHaveText('37');

  // Play on: a change from a guest goes through the new host.
  await tapOwn(bas, 'plus', 2);
  await expect(opponentLife(anna, 3)).toHaveText('37');
  await pass(anna, bas);
  await pass(bas, kim);
  await kim.page.getByTestId('next-turn').click();
  // Menno's phone is gone: the new host passes his turn.
  await expect(anna.page.getByTestId('turn-status')).toHaveAttribute('data-active', '1');
  await hostPassFor(anna);
  await expect(anna.page.getByTestId('turn-status')).toHaveAttribute('data-mine', 'true');
  await concede(bas);
  await concede(kim);
  // Menno is still "in" (his phone died): the host knocks him out for him, then wins.
  await anna.page.getByTestId('opponent-1').click();
  await anna.page.getByTestId('opponent-sheet-fix').click();
  await anna.page.getByTestId('panel-concede').click();
  await anna.page.getByTestId('panel-concede-yes').click();
  await expect(anna.page.getByTestId('ko-end')).toBeVisible();
  await anna.page.getByTestId('ko-end-yes').click();
  for (const d of [anna, bas, kim, tv]) {
    await expect(d.page.getByTestId('room-game-over-text')).toHaveText('Anna wins on turn 6');
  }
  await expectSynced([anna, bas, kim, tv]);
  await expectSameStoredLog([anna, bas, kim, tv], room);
  expectClean([anna, bas, kim, tv]);
});
