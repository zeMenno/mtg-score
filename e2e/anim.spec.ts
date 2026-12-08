/**
 * P4 animations on the shared tablet: danger levels, damage and healing, commander damage,
 * defeats by cause, revive on undo, victory, token flights, Calm mode / reduced motion, sound,
 * once-only playing, the Feel settings and visual snapshots of each danger level and defeat.
 *
 * The clock is paused (`pausedClock`): animations are removed by timers, so `page.clock.runFor`
 * decides exactly when an effect is over. CSS keyframes still run in real time.
 */
import type { Locator, Page } from '@playwright/test';
import { app, expect, test } from './fixtures';
import {
  changeCounter,
  closePanel,
  commanderDamage,
  koPrompt,
  lifeChange,
  newGame,
  openPanel,
  pausedClock,
  seat,
  tap,
  waitCommitted,
} from './game';

const DEFEAT_MS = 1800;
const VICTORY_MS = 3000;

const stats = (page: Page) => page.getByTestId('anim-stats');
const particles = (page: Page) => page.getByTestId('particles');
/** The seat's inner box (the one that shakes and turns grey). */
const inner = (page: Page, n: number): Locator => seat(page, n).locator('> div');

async function start(page: Page, players = 4, life: number | string = 40): Promise<void> {
  await pausedClock(page);
  await newGame(page, { players, life });
}

/** Takes a seat to `target` life from 40 by tapping, and commits it. */
async function setLife(page: Page, n: number, from: number, target: number): Promise<void> {
  await lifeChange(page, n, target - from);
}

async function knockOut(page: Page, n: number, cause: string): Promise<void> {
  await expect(koPrompt(page, n)).toHaveAttribute('data-cause', cause);
  await page.getByTestId(`seat-${n}-ko-yes`).click();
  await expect(seat(page, n)).toHaveAttribute('data-out', 'true');
}

test.describe('danger levels', () => {
  test('normal → warning → critical with a faster heartbeat → lethal pending → back', async ({
    page,
  }) => {
    await start(page);
    const danger = (n: number) => page.getByTestId(`seat-${n}-danger`);
    await expect(seat(page, 1)).toHaveAttribute('data-danger', 'normal');
    await expect(danger(1)).toHaveAttribute('data-level', 'normal');

    await setLife(page, 1, 40, 10);
    await expect(seat(page, 1)).toHaveAttribute('data-danger', 'warning');
    await expect(danger(1)).toHaveAttribute('data-heartbeat', '1500');

    await setLife(page, 2, 40, 5);
    await expect(seat(page, 2)).toHaveAttribute('data-danger', 'critical');
    await expect(danger(2)).toHaveAttribute('data-heartbeat', '1000');
    // The art desaturates in critical danger.
    await expect(inner(page, 2).locator('.fx-art')).toHaveAttribute('data-level', 'critical');

    await setLife(page, 3, 40, 2);
    await expect(danger(3)).toHaveAttribute('data-heartbeat', '700');
    // The heartbeat speed is a CSS custom property per seat.
    expect(await danger(3).evaluate((el) => el.style.getPropertyValue('--heartbeat'))).toBe(
      '700ms',
    );

    // 0 life: the rules ask → lethal pending (frozen, strongest vignette).
    await lifeChange(page, 3, -2);
    await expect(koPrompt(page, 3)).toBeVisible();
    await expect(seat(page, 3)).toHaveAttribute('data-danger', 'lethal');
    // "Not yet" → critical again.
    await page.getByTestId('seat-3-ko-no').click();
    await expect(seat(page, 3)).toHaveAttribute('data-danger', 'critical');
    // Healing takes it back to normal.
    await lifeChange(page, 1, 30);
    await expect(seat(page, 1)).toHaveAttribute('data-danger', 'normal');
  });

  test('poison and commander damage raise the level and their chips glow', async ({ page }) => {
    await start(page, 3);
    await changeCounter(page, 2, 'panel-counter-poison', 7);
    await expect(seat(page, 2)).toHaveAttribute('data-danger', 'warning');
    await expect(page.getByTestId('seat-2-chip-poison')).toHaveAttribute('data-danger', 'true');
    await changeCounter(page, 2, 'panel-counter-poison', 2);
    await expect(seat(page, 2)).toHaveAttribute('data-danger', 'critical');

    await commanderDamage(page, 3, 1, 14);
    await expect(seat(page, 3)).toHaveAttribute('data-danger', 'normal');
    await expect(page.getByTestId('seat-3-chip-cmdr-1-0')).not.toHaveAttribute('data-danger');
    await commanderDamage(page, 3, 1, 1);
    await expect(seat(page, 3)).toHaveAttribute('data-danger', 'warning');
    await expect(page.getByTestId('seat-3-chip-cmdr-1-0')).toHaveAttribute('data-danger', 'true');
  });

  test('thresholds are relative to the starting life (20)', async ({ page }) => {
    await start(page, 2, 20);
    await setLife(page, 1, 20, 6);
    await expect(seat(page, 1)).toHaveAttribute('data-danger', 'normal');
    await lifeChange(page, 1, -1);
    await expect(seat(page, 1)).toHaveAttribute('data-danger', 'warning');
    await lifeChange(page, 1, -3);
    await expect(seat(page, 1)).toHaveAttribute('data-danger', 'critical');
  });
});

test.describe('damage, healing and commander damage', () => {
  test('damage flashes red, shakes by the amount and flips the number down', async ({ page }) => {
    await start(page);
    await tap(page, 2, 'minus', 7);
    await page.clock.runFor(1200);
    await waitCommitted(page);
    await expect(page.getByTestId('seat-2-hit')).toHaveAttribute('data-kind', 'damage');
    await expect(inner(page, 2)).toHaveAttribute('data-shake', '6');
    await expect(page.getByTestId('seat-2-life').locator('.fx-flip')).toHaveAttribute(
      'data-dir',
      'down',
    );
    await expect(stats(page)).toHaveAttribute('data-life', '1');
    // Over after its time.
    await page.clock.runFor(700);
    await expect(page.getByTestId('seat-2-hit')).toHaveCount(0);
    await expect(inner(page, 2)).not.toHaveAttribute('data-shake');
  });

  test('healing glows green without a shake', async ({ page }) => {
    await start(page);
    await lifeChange(page, 1, 3);
    await expect(page.getByTestId('seat-1-hit')).toHaveAttribute('data-kind', 'heal');
    await expect(inner(page, 1)).not.toHaveAttribute('data-shake');
    await expect(page.getByTestId('seat-1-life').locator('.fx-flip')).toHaveAttribute(
      'data-dir',
      'up',
    );
  });

  test('commander damage slashes in the attacker colour; undo heals without a slash', async ({
    page,
  }) => {
    await start(page, 3);
    await commanderDamage(page, 2, 3, 5);
    await expect(page.getByTestId('seat-2-slash')).toHaveAttribute('data-from', '3');
    await expect(page.getByTestId('seat-2-hit')).toHaveAttribute('data-kind', 'damage');
    await expect(stats(page)).toHaveAttribute('data-commander', '1');
    await page.clock.runFor(900);
    await page.getByTestId('game-undo').click();
    await expect(page.getByTestId('seat-2-hit')).toHaveAttribute('data-kind', 'heal');
    await expect(page.getByTestId('seat-2-slash')).toHaveCount(0);
    await expect(stats(page)).toHaveAttribute('data-commander', '1');
  });
});

test.describe('defeat by cause', () => {
  test('life: the art shatters into shards, then the seat turns grey', async ({ page }) => {
    await start(page, 3);
    await lifeChange(page, 2, -40);
    await knockOut(page, 2, 'life');
    const fx = page.getByTestId('seat-2-defeat');
    await expect(fx).toHaveAttribute('data-cause', 'life');
    await expect(fx.locator('.fx-half')).toHaveCount(2);
    await expect(fx.locator('.fx-crack')).toHaveCount(1);
    expect(Number(await particles(page).getAttribute('data-emitted'))).toBeGreaterThan(0);
    // Not grey while the defeat plays (its colours would be grey too).
    await expect(inner(page, 2)).not.toHaveClass(/grayscale/);
    await page.clock.runFor(DEFEAT_MS);
    await expect(fx).toHaveCount(0);
    await expect(inner(page, 2)).toHaveClass(/grayscale/);
    await expect(stats(page)).toHaveAttribute('data-defeat', '1');
  });

  test("commander: a slash in the killer's colour, the art splits, the killer flashes", async ({
    page,
  }) => {
    await start(page, 3);
    await commanderDamage(page, 3, 1, 21);
    await knockOut(page, 3, 'commander');
    const fx = page.getByTestId('seat-3-defeat');
    await expect(fx).toHaveAttribute('data-cause', 'commander');
    await expect(fx.locator('.fx-slash')).toHaveCount(1);
    await expect(fx.locator('.fx-half')).toHaveCount(2);
    await expect(page.getByTestId('seat-1-killer')).toBeVisible();
  });

  test('poison: a green wash and drifting particles', async ({ page }) => {
    await start(page, 3);
    await changeCounter(page, 2, 'panel-counter-poison', 10);
    await knockOut(page, 2, 'poison');
    const fx = page.getByTestId('seat-2-defeat');
    await expect(fx).toHaveAttribute('data-cause', 'poison');
    await expect(fx.locator('.fx-wash')).toHaveCount(1);
    expect(Number(await particles(page).getAttribute('data-emitted'))).toBeGreaterThan(0);
    await expect(particles(page)).toHaveAttribute('data-running', 'true');
    // The canvas loop stops once every particle is gone.
    await page.clock.runFor(3000);
    await expect(particles(page)).toHaveAttribute('data-running', 'false');
  });

  test('concede: fades to grey with "Left the table"', async ({ page }) => {
    await start(page, 3);
    const panel = await openPanel(page, 2);
    await panel.getByTestId('panel-concede').click();
    await panel.getByTestId('panel-concede-yes').click();
    const fx = page.getByTestId('seat-2-defeat');
    await expect(fx).toHaveAttribute('data-cause', 'concede');
    await expect(fx).toContainText('Left the table');
    // No particles for a concede.
    await expect(particles(page)).toHaveAttribute('data-emitted', '0');
  });

  test('undo plays the defeat backwards (revive)', async ({ page }) => {
    await start(page, 3);
    await lifeChange(page, 2, -40);
    await knockOut(page, 2, 'life');
    await page.clock.runFor(DEFEAT_MS);
    await page.getByTestId('game-undo').click();
    await expect(seat(page, 2)).toHaveAttribute('data-out', 'false');
    const fx = page.getByTestId('seat-2-revive-fx');
    await expect(fx).toHaveAttribute('data-reverse', 'true');
    await expect(fx).toHaveAttribute('data-cause', 'life');
    await expect(stats(page)).toHaveAttribute('data-revive', '1');
    await page.clock.runFor(1200);
    await expect(fx).toHaveCount(0);
  });
});

test.describe('victory and tokens', () => {
  test('the last player standing gets a celebration after the defeat; it never blocks', async ({
    page,
  }) => {
    await start(page, 2);
    await lifeChange(page, 2, -40);
    await knockOut(page, 2, 'life');
    await page.getByTestId('ko-end-yes').click();
    // The celebration waits for the defeat to finish.
    await expect(page.getByTestId('victory')).toHaveCount(0);
    await page.clock.runFor(DEFEAT_MS);
    const victory = page.getByTestId('victory');
    await expect(victory).toBeVisible();
    await expect(victory).toHaveAttribute('data-winner', '1');
    await expect(victory).toContainText('Player 1 wins on turn 1');
    await expect(stats(page)).toHaveAttribute('data-victory', '1');
    // Clicks go through to the game summary underneath.
    await page.getByTestId('game-over-history').click();
    await expect(page.getByTestId('history-panel')).toBeVisible();
    await page.clock.runFor(VICTORY_MS);
    await expect(victory).toHaveCount(0);
  });

  test('the Monarch flies to its new holder', async ({ page }) => {
    await start(page, 3);
    const panel = await openPanel(page, 2, 'tokens');
    await panel.getByTestId('panel-monarch-take').click();
    await expect(page.getByTestId('token-fly-monarch')).toBeAttached();
    await expect(stats(page)).toHaveAttribute('data-token', '1');
    await closePanel(page);
    await page.clock.runFor(800);
    await expect(page.getByTestId('token-fly-monarch')).toHaveCount(0);
  });
});

test.describe('once per event', () => {
  test('a reload never replays the game', async ({ page }) => {
    await start(page, 3);
    await lifeChange(page, 2, -40);
    await knockOut(page, 2, 'life');
    await expect(stats(page)).toHaveAttribute('data-defeat', '1');
    await expect(stats(page)).toHaveAttribute('data-life', '1');
    await page.reload();
    await expect(page.getByTestId('game-screen')).toBeVisible();
    await expect(seat(page, 2)).toHaveAttribute('data-out', 'true');
    await expect(stats(page)).not.toHaveAttribute('data-defeat');
    await expect(stats(page)).not.toHaveAttribute('data-life');
    await expect(page.getByTestId('seat-2-defeat')).toHaveCount(0);
    await expect(particles(page)).toHaveAttribute('data-emitted', '0');
  });
});

test.describe('Calm mode and reduced motion', () => {
  async function expectCalm(page: Page) {
    await expect(page.locator('html')).toHaveAttribute('data-calm', 'true');
    // Danger by colour, icon and text — and no pulsing.
    await lifeChange(page, 1, -35);
    const label = page.getByTestId('seat-1-danger-label');
    await expect(label).toHaveText('Critical');
    expect(
      await page.getByTestId('seat-1-danger').evaluate((el) => getComputedStyle(el).animationName),
    ).toBe('none');
    // Damage: the colour flash stays, the shake and the flip go.
    await lifeChange(page, 2, -7);
    await expect(page.getByTestId('seat-2-hit')).toHaveAttribute('data-kind', 'damage');
    await expect(inner(page, 2)).not.toHaveAttribute('data-shake');
    expect(
      await page
        .getByTestId('seat-2-life')
        .locator('.fx-flip')
        .evaluate((el) => getComputedStyle(el).animationName),
    ).toBe('none');
    // A defeat without particles.
    await lifeChange(page, 3, -40);
    await knockOut(page, 3, 'life');
    await expect(page.getByTestId('seat-3-defeat')).toBeAttached();
    await expect(particles(page)).toHaveAttribute('data-emitted', '0');
  }

  test('prefers-reduced-motion turns it on', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await start(page, 3);
    await expectCalm(page);
  });

  test('the Calm mode setting turns it on (and off again)', async ({ page }) => {
    await page.goto(app('settings'));
    await page.getByTestId('settings-calm').check();
    await expect(page.locator('html')).toHaveAttribute('data-calm', 'true');
    await start(page, 3);
    await expectCalm(page);
    await page.goto(app('settings'));
    await page.getByTestId('settings-calm').uncheck();
    await expect(page.locator('html')).toHaveAttribute('data-calm', 'false');
    expect(await page.evaluate(() => localStorage.getItem('mtgscore.calm'))).toBeNull();
  });

  test('without Calm mode the danger label stays hidden (colour and pulse instead)', async ({
    page,
  }) => {
    await start(page, 2);
    await lifeChange(page, 1, -35);
    await expect(page.locator('html')).toHaveAttribute('data-calm', 'false');
    await expect(page.getByTestId('seat-1-danger-label')).toHaveCount(0);
    expect(
      await page.getByTestId('seat-1-danger').evaluate((el) => getComputedStyle(el).animationName),
    ).toBe('fx-heartbeat');
  });
});

test.describe('sound', () => {
  async function countAudio(page: Page) {
    await page.addInitScript(() => {
      const w = window as Window & { __oscillators?: number };
      w.__oscillators = 0;
      const Original = window.AudioContext;
      class Counting extends Original {
        override createOscillator(): OscillatorNode {
          w.__oscillators = (w.__oscillators ?? 0) + 1;
          return super.createOscillator();
        }
      }
      window.AudioContext = Counting;
    });
  }
  const oscillators = (page: Page) =>
    page.evaluate(() => (window as Window & { __oscillators?: number }).__oscillators ?? 0);

  test('is off by default', async ({ page }) => {
    await countAudio(page);
    await start(page, 2);
    await lifeChange(page, 1, -3);
    await expect(page.getByTestId('seat-1-hit')).toBeAttached();
    expect(await oscillators(page)).toBe(0);
  });

  test('plays when turned on in Settings', async ({ page }) => {
    await countAudio(page);
    await page.goto(app('settings'));
    await page.getByTestId('settings-sound').check();
    await start(page, 2);
    await lifeChange(page, 1, -3);
    await expect(page.getByTestId('seat-1-hit')).toBeAttached();
    expect(await oscillators(page)).toBeGreaterThan(0);
  });
});

test.describe('Settings → Feel', () => {
  test('toggles persist; danger thresholds can be changed and reset', async ({ page }) => {
    await page.goto(app('settings'));
    const feel = page.getByTestId('settings-feel');
    await expect(feel.getByTestId('settings-sound')).not.toBeChecked();
    await expect(feel.getByTestId('settings-vibration')).toBeChecked();
    await feel.getByTestId('settings-vibration').uncheck();
    await feel.getByTestId('settings-sound').check();
    const warnLife = feel.getByTestId('settings-danger-warning-life');
    await expect(warnLife.getByTestId('settings-danger-warning-life-value')).toHaveText('25');
    await warnLife.getByTestId('settings-danger-warning-life-plus').click();
    await expect(warnLife.getByTestId('settings-danger-warning-life-value')).toHaveText('30');
    // Critical can't go above warning.
    const critCmd = feel.getByTestId('settings-danger-critical-commander');
    await expect(
      feel
        .getByTestId('settings-danger-warning-commander')
        .getByTestId('settings-danger-warning-commander-plus'),
    ).toBeEnabled();
    await critCmd.getByTestId('settings-danger-critical-commander-plus').click();
    await critCmd.getByTestId('settings-danger-critical-commander-plus').click();
    await critCmd.getByTestId('settings-danger-critical-commander-plus').click();
    await expect(critCmd.getByTestId('settings-danger-critical-commander-plus')).toBeDisabled();
    await page.reload();
    await expect(feel.getByTestId('settings-vibration')).not.toBeChecked();
    await expect(feel.getByTestId('settings-sound')).toBeChecked();
    await expect(feel.getByTestId('settings-danger-warning-life-value')).toHaveText('30');
    await expect(feel.getByTestId('settings-danger-critical-commander-value')).toHaveText('21');

    // A seat at 12 of 40 (30 %) is in warning now.
    await start(page, 2);
    await lifeChange(page, 1, -28);
    await expect(seat(page, 1)).toHaveAttribute('data-danger', 'warning');

    await page.goto(app('settings'));
    await page.getByTestId('settings-danger-reset').click();
    await expect(feel.getByTestId('settings-danger-warning-life-value')).toHaveText('25');
    expect(await page.evaluate(() => localStorage.getItem('mtgscore.danger'))).toBeNull();
  });
});

test.describe('visual snapshots', () => {
  // Text is hidden and animations are stopped, so only the effect layers are compared.
  const options = {
    animations: 'disabled' as const,
    stylePath: 'e2e/fixtures/snapshot.css',
    maxDiffPixelRatio: 0.03,
  };

  test('each danger level', async ({ page }) => {
    await start(page, 4);
    await setLife(page, 2, 40, 10);
    await setLife(page, 3, 40, 3);
    await setLife(page, 4, 40, 0);
    await expect(koPrompt(page, 4)).toBeVisible();
    await expect(seat(page, 4)).toHaveAttribute('data-danger', 'lethal');
    // The asking phase of the prompt is loud for 3 s, then calms down: compare the calm one.
    await page.clock.runFor(3000);
    await expect(koPrompt(page, 4)).toHaveAttribute('data-state', 'waiting');
    await expect(seat(page, 1)).toHaveScreenshot('danger-normal.png', options);
    await expect(seat(page, 2)).toHaveScreenshot('danger-warning.png', options);
    await expect(seat(page, 3)).toHaveScreenshot('danger-critical.png', options);
    await expect(seat(page, 4)).toHaveScreenshot('danger-lethal.png', options);
  });

  for (const cause of ['life', 'commander', 'poison', 'concede'] as const) {
    test(`defeat end state: ${cause}`, async ({ page }) => {
      await start(page, 3);
      if (cause === 'life') await lifeChange(page, 2, -40);
      if (cause === 'commander') await commanderDamage(page, 2, 1, 21);
      if (cause === 'poison') await changeCounter(page, 2, 'panel-counter-poison', 10);
      if (cause === 'concede') {
        const panel = await openPanel(page, 2);
        await panel.getByTestId('panel-concede').click();
        await panel.getByTestId('panel-concede-yes').click();
      } else await knockOut(page, 2, cause);
      await page.clock.runFor(DEFEAT_MS);
      await expect(page.getByTestId('seat-2-defeat')).toHaveCount(0);
      await expect(seat(page, 2)).toHaveScreenshot(`defeat-${cause}.png`, options);
    });
  }
});
