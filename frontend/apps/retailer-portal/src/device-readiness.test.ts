import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..');
const html = readFileSync(join(root, 'index.html'), 'utf8');
const viteConfig = readFileSync(join(root, 'vite.config.ts'), 'utf8');

/** FE-9.03: the parts of the device matrix that can be settled by reading the build inputs. */
describe('device readiness (static)', () => {
  it('has a responsive viewport that does not block pinch-zoom (WCAG 1.4.4)', () => {
    const content = /<meta name="viewport" content="([^"]+)"/.exec(html)?.[1] ?? '';
    expect(content).toContain('width=device-width');
    expect(content).toContain('initial-scale=1');
    expect(content).not.toMatch(/maximum-scale|user-scalable/);
  });

  it('declares its language and direction on the root element', () => {
    expect(html).toMatch(/<html lang="en" dir="ltr">/);
  });

  it('builds for es2022, which every browser in the matrix supports (Chrome 94+, Safari 16+)', () => {
    expect(viteConfig).toContain("target: 'es2022'");
  });

  it('loads the app from one external module script (no inline script, CSP script-src self)', () => {
    expect(html.match(/<script\b/g)).toHaveLength(1);
    expect(html).toContain('<script type="module" src="/src/main.tsx"></script>');
  });
});
