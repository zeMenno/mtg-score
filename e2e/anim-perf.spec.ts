/**
 * Performance proxy for the P4 budget "60 fps with 6 critical seats on a mid-range Android"
 * (the real check is manual, see docs/PROGRESS.md): the phone profile with the CPU throttled 4×
 * through CDP, six seats in critical danger (vignette heartbeats, desaturated art, embers on the
 * particle canvas), frame times measured with requestAnimationFrame over 3 seconds.
 */
import { expect, test } from './fixtures';
import { newGame, seat, tap, waitCommitted } from './game';

/** Frame budget under 4× throttling: mean ≤ 20 ms (~50 fps), 95th percentile ≤ 34 ms (30 fps). */
const MEAN_BUDGET_MS = 20;
const P95_BUDGET_MS = 34;

test('six critical seats stay within the frame budget at 4× CPU throttling', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'Measured on the phone profile (the mid-range Android proxy).');
  // Starting life 8: critical is at 1 (12.5 %).
  await newGame(page, { players: 6, life: '8' });
  for (let n = 1; n <= 6; n++) await tap(page, n, 'minus', 7);
  await waitCommitted(page);
  for (let n = 1; n <= 6; n++)
    await expect(seat(page, n)).toHaveAttribute('data-danger', 'critical');
  // Embers keep the particle canvas busy, within its cap.
  await expect(page.getByTestId('particles')).toHaveAttribute('data-running', 'true');

  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const frames = await page.evaluate(
    () =>
      new Promise<number[]>((resolve) => {
        const times: number[] = [];
        let last = performance.now();
        const end = last + 3000;
        const frame = (t: number) => {
          times.push(t - last);
          last = t;
          if (t < end) requestAnimationFrame(frame);
          else resolve(times.slice(1));
        };
        requestAnimationFrame(frame);
      }),
  );
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const sorted = [...frames].sort((a, b) => a - b);
  const mean = frames.reduce((a, b) => a + b, 0) / frames.length;
  const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? Number.POSITIVE_INFINITY;
  test.info().annotations.push({
    type: 'frames',
    description: `${String(frames.length)} frames, mean ${mean.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms`,
  });
  expect(mean).toBeLessThanOrEqual(MEAN_BUDGET_MS);
  expect(p95).toBeLessThanOrEqual(P95_BUDGET_MS);
});
