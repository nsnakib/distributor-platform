import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type ProxyOptions } from 'vite';
import pkg from './package.json' with { type: 'json' };
import { precachePlugin } from './vite-plugins/precache';
import { securityHeadersPlugin } from './vite-plugins/security-headers';

/**
 * FE-0.06: tenant subdomains on *.localhost. `demo.shop.localhost:5174` resolves to 127.0.0.1 in
 * browsers. `/api` is proxied to the backend keeping the original Host header (no changeOrigin),
 * so the API resolves the tenant from Host exactly as it does behind the edge in production.
 */
const apiProxy: Record<string, ProxyOptions> = {
  '/api': {
    target: process.env.API_PROXY_TARGET ?? 'http://localhost:8080',
    changeOrigin: false,
    secure: false,
  },
};

const PORT = 5174;
const allowedHosts = ['.shop.localhost'];

export default defineConfig({
  plugins: [react(), tailwindcss(), precachePlugin(), securityHeadersPlugin()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  server: { port: PORT, strictPort: true, allowedHosts, proxy: apiProxy },
  preview: { port: PORT, strictPort: true, allowedHosts, proxy: apiProxy },
  build: { target: 'es2022', sourcemap: true, manifest: true },
});
