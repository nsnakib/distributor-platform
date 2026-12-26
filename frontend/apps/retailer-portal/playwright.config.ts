import { defineConfig, devices } from '@playwright/test';

const PORT = 4175;

/**
 * FE-8.05: browser journeys of the retailer portal on an emulated phone (Pixel 5) against the
 * production build. Every API call is mocked in the tests (`context.route`), so no backend is
 * needed. Run: `pnpm --filter @distributor/retailer-portal e2e`.
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  outputDir: './node_modules/.cache/playwright-results',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: [['list']],
  use: {
    ...devices['Pixel 5'],
    // Tenant hosts are `{slug}.shop.localhost`; Chromium resolves *.localhost to the loopback.
    baseURL: `http://demo.shop.localhost:${PORT}`,
    locale: 'en-US',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'phone', use: { browserName: 'chromium' } }],
  webServer: {
    command: `pnpm exec vite build && pnpm exec vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: false,
    timeout: 180_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
