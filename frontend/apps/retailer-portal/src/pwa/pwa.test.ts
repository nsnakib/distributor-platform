import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const publicDir = join(__dirname, '..', '..', 'public');
const read = (name: string) => readFileSync(join(publicDir, name), 'utf8');

describe('PWA files', () => {
  const manifest = JSON.parse(read('manifest.webmanifest')) as {
    display: string;
    start_url: string;
    scope: string;
    icons: { src: string; sizes: string; purpose: string }[];
  };

  it('is an installable standalone app', () => {
    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url.startsWith('/')).toBe(true);
    expect(manifest.scope).toBe('/');
  });

  it('has 192 and 512 icons plus a maskable one, and the files exist', () => {
    const sizes = manifest.icons.map((icon) => icon.sizes);
    expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));
    expect(manifest.icons.some((icon) => icon.purpose === 'maskable')).toBe(true);
    for (const icon of manifest.icons)
      expect(existsSync(join(publicDir, icon.src)), icon.src).toBe(true);
  });

  it('has an offline page with the retailer-facing message', () => {
    expect(read('offline.html')).toMatch(/offline|connection/i);
  });

  it('keeps /api out of the service worker (orders, prices and balances are always live)', () => {
    const worker = read('sw.js');
    expect(worker).toMatch(/pathname\.startsWith\('\/api\/'\)\) return/);
    expect(worker).not.toMatch(/cache\.(put|add)\([^)]*\/api/);
  });

  it('falls back to the cached shell and then the offline page for navigations', () => {
    const worker = read('sw.js');
    expect(worker).toContain('/offline.html');
    expect(worker).toContain('__BUILD_ID__');
  });
});
