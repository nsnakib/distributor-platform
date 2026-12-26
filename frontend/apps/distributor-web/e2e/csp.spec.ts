import { expect, test } from './fixtures';
import { mockApi } from './mock-api';

/** The Content-Security-Policy and friends reach the browser, and the app runs inside them. */
test.describe('Security headers and CSP (FE-9.02)', () => {
  test('the staff app and the delivery PWA carry the policy; only delivery may use geolocation', async ({
    page,
    context,
  }) => {
    await mockApi(context);
    const staff = await page.goto('/login');
    const headers = staff?.headers() ?? {};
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
    await expect(page.locator('#root > *').first()).toBeAttached();

    const delivery = await page.goto('/delivery');
    const deliveryPolicy = delivery?.headers()['permissions-policy'] ?? '';
    expect(deliveryPolicy).toContain('geolocation=(self)');
    expect(deliveryPolicy).toContain('camera=()');
    expect(deliveryPolicy).toContain('microphone=()');
    await expect(page.getByRole('heading', { name: 'My trip' })).toBeVisible();
    // The service worker registers under `worker-src 'self'` and takes control.
    await expect
      .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
      .toBe(true);

    // A dialog (Radix scroll lock injects a <style>) opens without a violation.
    await page
      .getByRole('link', { name: /Rahman General Store/ })
      .first()
      .click();
    await page.getByRole('button', { name: 'Could not deliver' }).click();
    await expect(page.getByRole('dialog', { name: 'Could not deliver' })).toBeVisible();
    await expect(page.locator('body')).toHaveAttribute('data-scroll-locked', /.+/);
  });

  test('form validation (zod) does not need eval', async ({ page }) => {
    // Anonymous visit: no API call is made before the form is submitted.
    await page.goto('/login');
    await page.getByRole('textbox', { name: 'Email' }).fill('not-an-email');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByText('Enter a valid email address.')).toBeVisible();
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
