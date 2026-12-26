import type { Plugin } from 'vite';
import { headersFor } from '../../../deploy/security-headers';

/**
 * FE-9.02: serves the production security headers (CSP, Permissions-Policy, HSTS, ...) from the
 * preview server, so the e2e suites, Lighthouse and manual checks run under the same policy as
 * production. The definition is deploy/headers.json. Not applied to the dev server: Vite's HMR
 * client and React Refresh need inline script and websockets that a strict CSP forbids.
 */
export const securityHeadersPlugin = (): Plugin => ({
  name: 'dp-security-headers',
  apply: 'serve',
  configurePreviewServer(server) {
    server.middlewares.use((request, response, next) => {
      const { pathname } = new URL(request.url ?? '/', 'http://localhost');
      for (const [name, value] of Object.entries(
        headersFor('retailer-portal', pathname, { production: false }),
      )) {
        response.setHeader(name, value);
      }
      next();
    });
  },
});
