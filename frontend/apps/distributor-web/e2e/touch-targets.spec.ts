import { expect, test } from './fixtures';
import { mockApi } from './mock-api';
import { smallTargets } from './touch-targets';

/** FE-9.01: every control a driver taps is at least 44 × 44 px, measured in the real layout. */
test.describe('Touch targets in the delivery PWA (FE-9.01)', () => {
  test('the trip, a stop, its dialogs and the header have no target under 44 px', async ({
    page,
    context,
  }) => {
    await mockApi(context);
    await page.goto('/delivery');
    await expect(page.getByRole('heading', { name: 'My trip' })).toBeVisible();
    await expect(page.getByRole('link', { name: /Rahman General Store/ }).first()).toBeVisible();
    expect(await smallTargets(page), 'my trip').toEqual([]);
    await expect(page).toHaveTitle('My trip | My deliveries');

    await page
      .getByRole('link', { name: /Rahman General Store/ })
      .first()
      .click();
    await expect(page.getByRole('button', { name: 'Confirm delivery' })).toBeVisible();
    await expect(page.getByRole('main')).toBeFocused();
    expect(await smallTargets(page), 'stop').toEqual([]);

    await page.getByRole('button', { name: 'Could not deliver' }).click();
    const dialog = page.getByRole('dialog', { name: 'Could not deliver' });
    await expect(dialog).toBeVisible();
    expect(await smallTargets(page), 'fail dialog').toEqual([]);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: 'Could not deliver' })).toBeFocused();
  });
});
