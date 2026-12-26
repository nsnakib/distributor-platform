import { expect, test } from './fixtures';
import { mockApi } from './mock-api';

/** A cheap 3G: about 400 kbit/s down and up with 400 ms round trips. */
const SLOW_3G = {
  offline: false,
  latency: 400,
  downloadThroughput: (400 * 1000) / 8,
  uploadThroughput: (400 * 1000) / 8,
};

/** Budgets for a driver on a poor connection (encoded bytes over the wire, JavaScript only). */
const JS_BUDGET_BYTES = 450_000;
const USABLE_BUDGET_MS = 45_000;

test.describe('Throttled 3G (FE-6.05)', () => {
  // Measure the first visit alone: no service worker filling its cache in the background.
  test.use({ serviceWorkers: 'block' });

  test('the stop list is usable and the delivery route stays light', async ({ page, context }) => {
    const api = await mockApi(context);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', SLOW_3G);

    const scripts = new Map<string, number>();
    const types = new Map<string, string>();
    cdp.on('Network.responseReceived', (event) => {
      types.set(event.requestId, `${event.type}`);
    });
    cdp.on('Network.loadingFinished', (event) => {
      if (types.get(event.requestId) === 'Script') {
        scripts.set(event.requestId, event.encodedDataLength);
      }
    });

    const started = Date.now();
    await page.goto('/delivery', { waitUntil: 'commit' });
    await expect(page.getByRole('link', { name: /Rahman General Store/ }).first()).toBeVisible({
      timeout: USABLE_BUDGET_MS,
    });
    const usableAfter = Date.now() - started;

    const jsBytes = [...scripts.values()].reduce((total, bytes) => total + bytes, 0);
    test.info().annotations.push({
      type: 'metrics',
      description: `usable after ${usableAfter} ms, ${jsBytes} B of JavaScript in ${scripts.size} files`,
    });
    console.log(
      `3G: stop list usable after ${usableAfter} ms; JavaScript transferred ${jsBytes} bytes (${scripts.size} files)`,
    );
    expect(scripts.size).toBeGreaterThan(0);
    expect(jsBytes).toBeLessThan(JS_BUDGET_BYTES);
    expect(usableAfter).toBeLessThan(USABLE_BUDGET_MS);

    // Usable means the driver can act: open a stop and see the large controls.
    await page
      .getByRole('link', { name: /Rahman General Store/ })
      .first()
      .click();
    await expect(page.getByRole('button', { name: 'Confirm delivery' })).toBeVisible();
    const box = await page.getByRole('button', { name: 'Confirm delivery' }).boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(48);
    expect(api.unhandled).toEqual([]);
  });
});
