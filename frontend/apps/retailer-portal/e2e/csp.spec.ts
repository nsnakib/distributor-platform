import { expect, test } from './fixtures';
import { mockApi } from './mock-api';

/** The Content-Security-Policy and friends reach the browser, and the app runs inside them. */
test.describe('Security headers and CSP (FE-9.02)', () => {
  test.use({ allowCspViolations: false });

  test('the document carries the policy and the app works under it', async ({ page, context }) => {
    await mockApi(context, { signedIn: true });
    const response = await page.goto('/catalogue');
    const headers = response?.headers() ?? {};
    const csp = headers['content-security-policy'] ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self';");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("worker-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['strict-transport-security']).toContain('max-age=');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['cross-origin-opener-policy']).toBe('same-origin');
    expect(headers['cross-origin-resource-policy']).toBe('same-origin');
    expect(headers['permissions-policy']).toContain('geolocation=()');
    expect(headers['permissions-policy']).toContain('camera=()');
    expect(headers['permissions-policy']).toContain('microphone=()');

    await expect(page.getByRole('heading', { name: 'Cola 250 ml' })).toBeVisible();
    // No inline script ever ran, and the service worker registered under `worker-src 'self'`.
    await expect
      .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
      .toBe(true);

    // Dialog (Radix scroll lock injects a <style>) and toast (sonner injects a <style>).
    await page.getByRole('button', { name: 'Add to cart: Cola 250 ml' }).click();
    await page.getByRole('link', { name: /^Cart/ }).click();
    await page.getByRole('button', { name: 'Empty the cart' }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible();
    await expect(page.locator('body')).toHaveAttribute('data-scroll-locked', /.+/);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    await page.evaluate(() => {
      new BroadcastChannel('dp-auth').postMessage({ type: 'signed-out', reason: 'remote-logout' });
    });
    await expect(page.getByText('You signed out in another tab.')).toBeVisible();
    // The toast got its styles: it is positioned (a fixed toaster), not an unstyled block.
    const position = await page
      .locator('[data-sonner-toaster]')
      .evaluate((element) => getComputedStyle(element).position);
    expect(position).toBe('fixed');
  });

  test.describe('provoking a violation', () => {
    test.use({ allowCspViolations: true });

    test('negative control: the policy really blocks an inline script', async ({
      page,
      context,
    }) => {
      await mockApi(context);
      await page.goto('/login');
      const blocked = await page.evaluate(
        () =>
          new Promise<string>((resolve) => {
            document.addEventListener('securitypolicyviolation', (event) =>
              resolve(event.violatedDirective),
            );
            const script = document.createElement('script');
            script.textContent = 'window.__ran = true';
            document.head.append(script);
          }),
      );
      expect(blocked).toBe('script-src-elem');
      expect(await page.evaluate(() => '__ran' in window)).toBe(false);
    });
  });
});
