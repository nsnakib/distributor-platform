import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..', '..');
const publicDir = join(root, 'public');
const read = (name: string) => readFileSync(join(publicDir, name), 'utf8');

interface Manifest {
  display: string;
  start_url: string;
  scope: string;
  orientation: string;
  icons: { src: string; sizes: string; purpose: string }[];
}
const manifest = JSON.parse(read('manifest.webmanifest')) as Manifest;

/** FE-9.03: what can be checked about the installable delivery app without a device. */
describe('delivery PWA files', () => {
  it('is an installable standalone app that opens the delivery screens', () => {
    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBe('/delivery');
    expect(manifest.scope).toBe('/');
  });

  it('does not lock the orientation (tablets are used in landscape; WCAG 1.3.4)', () => {
    expect(manifest.orientation).toBe('any');
  });

  it('has 192 and 512 PNG icons plus a maskable one, and the files exist', () => {
    const sizes = manifest.icons.map((icon) => icon.sizes);
    expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));
    expect(manifest.icons.some((icon) => icon.purpose === 'maskable')).toBe(true);
    for (const icon of manifest.icons)
      expect(existsSync(join(publicDir, icon.src)), icon.src).toBe(true);
  });

  it('gives iOS a PNG home-screen icon and a theme colour in index.html', () => {
    const html = readFileSync(join(root, 'index.html'), 'utf8');
    expect(html).toContain('<link rel="apple-touch-icon" href="/icon-192.png" />');
    expect(html).toContain('name="theme-color"');
  });

  it('keeps /api out of the service worker cache', () => {
    const worker = read('sw.js');
    expect(worker).toMatch(/pathname\.startsWith\('\/api\/'\)\) return/);
  });
});
