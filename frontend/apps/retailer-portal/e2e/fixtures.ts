import { expect, test as base } from '@playwright/test';

/**
 * FE-9.02: every browser test also guards the Content-Security-Policy. The preview server sends
 * the production policy (deploy/headers.json), so a blocked script, style, image or request shows
 * up as a console error and fails the journey that caused it. A test that provokes a violation on
 * purpose (the negative control) sets `allowCspViolations`.
 */
export const test = base.extend<{ cspGuard: undefined; allowCspViolations: boolean }>({
  allowCspViolations: [false, { option: true }],
  cspGuard: [
    async ({ page, allowCspViolations }, use) => {
      const violations: string[] = [];
      page.on('console', (message) => {
        if (/Content Security Policy|Refused to /i.test(message.text())) {
          violations.push(message.text());
        }
      });
      await use(undefined);
      if (!allowCspViolations) expect(violations, 'Content-Security-Policy violations').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
