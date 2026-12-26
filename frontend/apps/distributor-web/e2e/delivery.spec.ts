import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { mockApi, type MockApi } from './mock-api';

const stopLink = (page: Page, retailer: string) =>
  page.getByRole('link', { name: new RegExp(retailer) }).first();

/** Switch the phone off or on: the browser's own offline mode and every API call failing. */
const setNetwork = async (context: BrowserContext, api: MockApi, up: boolean) => {
  api.down = !up;
  await context.setOffline(!up);
};

/** The first visit: the trip loads and the service worker takes over and fills its cache. */
const openTrip = async (page: Page) => {
  await page.goto('/delivery');
  await expect(page.getByRole('heading', { name: 'My trip' })).toBeVisible();
  await expect(stopLink(page, 'Rahman General Store')).toBeVisible();
  await expect(stopLink(page, 'Cash Mart')).toBeVisible();
  await expect(page.getByText('0 of 2 stops done')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true);
  // Everything the build lists for the delivery screens is in the cache.
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const manifest = (await (await fetch('/precache-manifest.json')).json()) as {
          urls: string[];
        };
        const cached = new Set<string>();
        for (const name of await caches.keys()) {
          for (const request of await (await caches.open(name)).keys()) {
            cached.add(new URL(request.url).pathname);
          }
        }
        return manifest.urls.every((url) => cached.has(url));
      }),
    )
    .toBe(true);
};

/** Partly confirm stop 1 (one short) and fail stop 2, while whatever the network is doing. */
const recordTwoActions = async (page: Page) => {
  await stopLink(page, 'Rahman General Store').click();
  await page
    .getByRole('button', { name: 'Increase: Short (missing from the vehicle), Cola 250 ml' })
    .click();
  await page.getByRole('button', { name: 'Confirm delivery' }).click();
  await expect(page.getByText('Waiting to sync').first()).toBeVisible();
  await page.getByRole('link', { name: 'My trip' }).first().click();

  await stopLink(page, 'Cash Mart').click();
  await page.getByRole('button', { name: 'Could not deliver' }).click();
  const dialog = page.getByRole('dialog', { name: 'Could not deliver' });
  await dialog.getByLabel('Reason').selectOption({ label: 'Shop closed' });
  await dialog.getByRole('button', { name: 'Mark as failed' }).click();
  await expect(page.getByText('Waiting to sync').first()).toBeVisible();
  await page.getByRole('link', { name: 'My trip' }).first().click();
};

test.describe('Driver journeys (FE-6.05)', () => {
  test('works offline: two stops queued, then synced with the same keys, invoice shown', async ({
    page,
    context,
  }) => {
    const api = await mockApi(context);
    api.syncMode = 'flaky-then-ok';
    await openTrip(page);

    await setNetwork(context, api, false);
    await expect(page.getByText('Offline', { exact: true })).toBeVisible();
    await recordTwoActions(page);
    await expect(page.getByText('2 waiting')).toBeVisible();
    expect(api.syncRequests).toHaveLength(0);

    await setNetwork(context, api, true);

    // First attempt hits a 503; the retry sends the very same actions with the same keys.
    await expect.poll(() => api.syncRequests.length, { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
    await expect(page.getByText(/^\d+ waiting$/)).toBeHidden();
    const [first, second] = api.syncRequests;
    expect(first?.actions).toHaveLength(2);
    expect(second?.actions.map((action) => action.idempotencyKey)).toEqual(
      first?.actions.map((action) => action.idempotencyKey),
    );
    expect(new Set(first?.actions.map((action) => action.idempotencyKey)).size).toBe(2);
    expect(first?.actions.map((action) => action.type)).toEqual(['CONFIRM', 'FAIL']);
    expect(first?.actions[0]?.sequence).toBeLessThan(first?.actions[1]?.sequence ?? 0);
    expect(first?.deviceId).toMatch(/^pwa-/);
    await expect(page.getByText(/Last synced/)).toBeVisible();

    await stopLink(page, 'Rahman General Store').click();
    await expect(page.getByText(/INV-000501/)).toBeVisible();
    await expect(page.getByText('Waiting to sync')).toHaveCount(0);
    // The free line was settled at 3 by the server, the driver had sent 4.
    await expect(
      page.getByText('Cola 250 ml: you entered 4 PCS, the system recorded 3 PCS.'),
    ).toBeVisible();
    expect(api.unhandled).toEqual([]);
  });

  test('tells the driver when the server refused an action', async ({ page, context }) => {
    const api = await mockApi(context);
    api.syncMode = 'reject-confirm';
    await openTrip(page);
    await setNetwork(context, api, false);
    await recordTwoActions(page);
    await expect(page.getByText('2 waiting')).toBeVisible();

    await setNetwork(context, api, true);

    const badge = page.getByRole('button', { name: '1 conflict' });
    await expect(badge).toBeVisible();
    await badge.click();
    const sheet = page.getByRole('dialog', { name: 'Not applied' });
    await expect(sheet).toContainText('Delivery confirmation');
    await expect(sheet).toContainText('Rahman General Store');
    await expect(sheet).toContainText(
      'This delivery was already completed or changed. Refresh to see its current state.',
    );
    await sheet.getByRole('button', { name: 'Dismiss' }).click();
    await expect(page.getByRole('button', { name: '1 conflict' })).toBeHidden();
    // The server's state won: the stop shows as delivered, nothing is waiting any more.
    await expect(page.getByText(/^\d+ waiting$/)).toBeHidden();
    await expect(page.getByText('Delivered').first()).toBeVisible();
  });

  test('opens from the phone after a reload with no network at all', async ({ page, context }) => {
    const api = await mockApi(context);
    await openTrip(page);
    await setNetwork(context, api, false);
    await page.reload();

    await expect(page.getByRole('heading', { name: 'My trip' })).toBeVisible();
    await expect(stopLink(page, 'Rahman General Store')).toBeVisible();
    await expect(page.getByText('Offline', { exact: true })).toBeVisible();
    await stopLink(page, 'Rahman General Store').click();
    await expect(page.getByRole('button', { name: 'Confirm delivery' })).toBeVisible();
  });
});
