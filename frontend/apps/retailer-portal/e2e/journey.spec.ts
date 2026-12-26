import { expect, test } from './fixtures';
import { mockApi } from './mock-api';

test.describe('Retailer journey on a phone (FE-8.05)', () => {
  test('sign in with a code, search, add to cart, check out and track the order', async ({
    page,
    context,
  }) => {
    const api = await mockApi(context);

    // Anonymous visitors land on the login screen.
    await page.goto('/');
    await expect(page).toHaveURL(/\/login/);
    await page.getByLabel('Phone number').fill('+8801711000000');
    await page.getByRole('button', { name: 'Send code' }).click();
    await page.getByLabel('6-digit code').fill('123456');
    await page.getByRole('button', { name: 'Verify and sign in' }).click();

    // Home, then the catalogue.
    await expect(page.getByRole('heading', { name: 'Hello, Rahman Store' })).toBeVisible();
    await page.getByRole('link', { name: 'Browse the catalogue' }).click();
    await expect(page.getByRole('heading', { name: 'Cola 250 ml' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Mango Juice 1 L' })).toBeVisible();
    await expect(page.getByText('Buy 10 get 1 free')).toBeVisible();
    await expect(page.getByText('Low stock')).toBeVisible();

    // Search is debounced and lives in the URL.
    await page.getByRole('searchbox', { name: 'Search products by name or code' }).fill('cola');
    await expect(page).toHaveURL(/q=cola/);
    await expect(page.getByRole('heading', { name: 'Mango Juice 1 L' })).toBeHidden();
    expect(api.searches).toContain('cola');

    // Add two colas: the stepper replaces the button and the cart tab shows the count.
    await page.getByRole('button', { name: 'Add to cart: Cola 250 ml' }).click();
    await page.getByRole('button', { name: 'More: Cola 250 ml' }).click();
    await expect(page.getByLabel('Quantity: Cola 250 ml')).toHaveValue('2');
    await expect(page.getByTestId('cart-badge')).toContainText('1');

    // The cart, then checkout.
    await page.getByRole('link', { name: /^Cart/ }).click();
    await expect(page.getByRole('heading', { name: 'Your cart' })).toBeVisible();
    await expect(page.getByText('Cola 250 ml').first()).toBeVisible();
    await page.getByRole('link', { name: 'Go to checkout' }).click();
    await expect(page.getByRole('heading', { name: 'Place your order' })).toBeVisible();
    await page.getByRole('button', { name: 'Place order' }).click();

    // The order confirmation, then tracking.
    await expect(page.getByRole('heading', { name: 'Order placed' })).toBeVisible();
    await expect(page.getByText('SO-000777').first()).toBeVisible();
    await page.getByRole('link', { name: 'Track this order' }).click();
    await expect(page.getByRole('heading', { name: 'SO-000777' })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Order progress' })).toBeVisible();
    await expect(page.getByText('Placed').first()).toBeVisible();

    expect(api.placeKeys).toHaveLength(1);
    expect(api.placeKeys[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(api.unhandled).toEqual([]);
  });

  test('fits a 360 px phone without sideways scrolling and has large touch targets', async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await mockApi(context, { signedIn: true });
    await page.goto('/catalogue');
    await expect(page.getByRole('heading', { name: 'Cola 250 ml' })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    const add = page.getByRole('button', { name: 'Add to cart: Cola 250 ml' });
    expect((await add.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    for (const tab of ['Catalogue', 'Cart', 'Orders', 'Account']) {
      const box = await page
        .getByRole('navigation', { name: 'Main menu' })
        .getByText(tab)
        .boundingBox();
      expect(box).not.toBeNull();
    }
  });

  test('is installable and keeps working shell-first when the network drops', async ({
    page,
    context,
  }) => {
    await mockApi(context, { signedIn: true });
    await page.goto('/catalogue');
    await expect(page.getByRole('heading', { name: 'Cola 250 ml' })).toBeVisible();

    const manifest = await page.evaluate(async () => {
      const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
      const response = await fetch(link?.href ?? '');
      return (await response.json()) as {
        icons: { sizes: string; src: string }[];
        display: string;
      };
    });
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons.map((icon) => icon.sizes)).toEqual(
      expect.arrayContaining(['192x192', '512x512']),
    );

    await expect
      .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
      .toBe(true);
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const list = (await (await fetch('/precache-manifest.json')).json()) as {
            urls: string[];
          };
          const cached = new Set<string>();
          for (const name of await caches.keys()) {
            for (const request of await (await caches.open(name)).keys()) {
              cached.add(new URL(request.url).pathname);
            }
          }
          return list.urls.every((url) => cached.has(url)) && cached.has('/offline.html');
        }),
      )
      .toBe(true);

    // Offline: the app shell still opens (from the cache) and says there is no connection.
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByText('No connection').first()).toBeVisible();
  });
});
