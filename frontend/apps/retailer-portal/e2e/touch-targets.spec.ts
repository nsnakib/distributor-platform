import { expect, test } from './fixtures';
import { mockApi } from './mock-api';
import { smallTargets } from './touch-targets';

/** FE-9.01: every control a retailer taps is at least 44 × 44 px, measured in the real layout. */
test.describe('Touch targets on a phone (FE-9.01)', () => {
  test('sign-in, home, catalogue, cart and the confirm dialog have no target under 44 px', async ({
    page,
    context,
  }) => {
    await mockApi(context);
    await page.goto('/login');
    await page.getByLabel('Phone number').fill('+8801711000000');
    expect(await smallTargets(page), 'login').toEqual([]);
    await page.getByRole('button', { name: 'Send code' }).click();
    await page.getByLabel('6-digit code').fill('12');
    expect(await smallTargets(page), 'verify').toEqual([]);
    await page.getByLabel('6-digit code').fill('123456');
    await page.getByRole('button', { name: 'Verify and sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Hello, Rahman Store' })).toBeVisible();
    expect(await smallTargets(page), 'home').toEqual([]);

    await page.getByRole('link', { name: 'Browse the catalogue' }).click();
    await expect(page.getByRole('heading', { name: 'Cola 250 ml' })).toBeVisible();
    expect(await smallTargets(page), 'catalogue').toEqual([]);
    await page.getByRole('button', { name: 'Add to cart: Cola 250 ml' }).click();
    await page.getByRole('button', { name: 'More: Cola 250 ml' }).click();
    expect(await smallTargets(page), 'catalogue with stepper').toEqual([]);

    await page.getByRole('link', { name: /^Cart/ }).click();
    await expect(page.getByRole('heading', { name: 'Your cart' })).toBeVisible();
    expect(await smallTargets(page), 'cart').toEqual([]);
    await page.getByRole('button', { name: 'Empty the cart' }).click();
    await expect(page.getByRole('alertdialog')).toBeVisible();
    expect(await smallTargets(page), 'confirm dialog').toEqual([]);
  });

  test('the signed-in screens a retailer opens from the bottom bar', async ({ page, context }) => {
    await mockApi(context, { signedIn: true });
    for (const path of [
      '/checkout',
      '/orders',
      '/account',
      '/payments/new',
      '/returns/new',
      '/notifications',
    ]) {
      await page.goto(path);
      await expect(page.getByRole('main')).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(await smallTargets(page), path).toEqual([]);
    }
  });

  test('the page is titled and focus moves to the main region after navigating', async ({
    page,
    context,
  }) => {
    await mockApi(context, { signedIn: true });
    await page.goto('/catalogue');
    await expect(page.getByRole('heading', { name: 'Cola 250 ml' })).toBeVisible();
    await expect(page).toHaveTitle(/ \| Shop$/);
    await page
      .getByRole('navigation', { name: 'Main menu' })
      .getByRole('link', { name: /Account/ })
      .click();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('main')).toBeFocused();
    await expect(page).toHaveTitle(/ \| Shop$/);
  });
});
