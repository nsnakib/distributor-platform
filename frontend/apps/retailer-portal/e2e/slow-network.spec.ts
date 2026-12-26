import { expect, test } from './fixtures';
import { mockApi } from './mock-api';

/** Chrome DevTools "Fast 3G": 1.6 Mbit/s down, 750 kbit/s up, 562 ms round trips. */
const FAST_3G = {
  offline: false,
  latency: 562,
  downloadThroughput: (1.6 * 1024 * 1024) / 8,
  uploadThroughput: (750 * 1024) / 8,
};

/** Budgets for a retailer on a poor connection (encoded bytes over the wire, JavaScript only). */
const JS_BUDGET_BYTES = 200_000;
const USABLE_BUDGET_MS = 10_000;

test.describe('Throttled fast 3G (FE-8.05, D17)', () => {
  // Measure the first visit alone: no service worker filling its cache in the background.
  test.use({ serviceWorkers: 'block' });

  test('the catalogue is usable on a cold visit and the first route stays light', async ({
    page,
    context,
  }) => {
    const api = await mockApi(context, { signedIn: true });
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', FAST_3G);

    const scripts = new Map<string, number>();
    const types = new Map<string, string>();
    cdp.on('Network.responseReceived', (event) => {
      types.set(event.requestId, `${event.type}`);
    });
    cdp.on('Network.loadingFinished', (event) => {
      if (types.get(event.requestId) === 'Script')
        scripts.set(event.requestId, event.encodedDataLength);
    });

    const started = Date.now();
    await page.goto('/catalogue', { waitUntil: 'commit' });
    await expect(page.getByRole('heading', { name: 'Cola 250 ml' })).toBeVisible({
      timeout: USABLE_BUDGET_MS * 2,
    });
    const usableAfter = Date.now() - started;

    // Usable means the retailer can act: add a product and see the cart count.
    await page.getByRole('button', { name: 'Add to cart: Cola 250 ml' }).click();
    await expect(page.getByTestId('cart-badge')).toContainText('1');
    const actedAfter = Date.now() - started;

    const jsBytes = [...scripts.values()].reduce((total, bytes) => total + bytes, 0);
    test.info().annotations.push({
      type: 'metrics',
      description: `catalogue usable after ${usableAfter} ms, first add after ${actedAfter} ms, ${jsBytes} B of JavaScript in ${scripts.size} files`,
    });
    console.log(
      `Fast 3G: catalogue usable after ${usableAfter} ms (first add to cart after ${actedAfter} ms); JavaScript transferred ${jsBytes} bytes (${scripts.size} files)`,
    );
    expect(scripts.size).toBeGreaterThan(0);
    expect(jsBytes).toBeLessThan(JS_BUDGET_BYTES);
    expect(usableAfter).toBeLessThan(USABLE_BUDGET_MS);
    expect(api.unhandled).toEqual([]);
  });
});
