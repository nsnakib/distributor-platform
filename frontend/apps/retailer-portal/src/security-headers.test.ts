import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  APP_NAMES,
  buildCsp,
  findInlineCode,
  headersFor,
  nginxFiles,
  type AppName,
} from '../../../deploy/security-headers';

const APP: AppName = 'retailer-portal';
/** Only the staff app hosts the delivery PWA (under /delivery); the portal never needs geolocation. */
const HAS_DELIVERY_PWA = false as boolean;
const root = resolve(import.meta.dirname, '..');
const deploy = resolve(root, '../../deploy');

const directives = (policy: string) =>
  new Map(
    policy.split(/;\s*/).map((part) => {
      const [name = '', ...sources] = part.split(' ');
      return [name, sources] as const;
    }),
  );

describe('Content-Security-Policy (FE-9.02)', () => {
  const csp = directives(buildCsp({ production: true }));

  it('allows scripts only from this origin: no inline, no eval', () => {
    expect(csp.get('script-src')).toEqual(["'self'"]);
    expect(csp.get('default-src')).toEqual(["'self'"]);
    for (const [name, sources] of csp) {
      expect(sources, name).not.toContain("'unsafe-eval'");
      expect(sources, name).not.toContain("'wasm-unsafe-eval'");
      if (name !== 'style-src-elem') expect(sources, name).not.toContain("'unsafe-inline'");
    }
  });

  it('keeps the documented style exception to style elements only', () => {
    // Sonner and Radix (react-remove-scroll) inject a <style> at runtime; style attributes stay blocked.
    expect(csp.get('style-src')).toEqual(["'self'"]);
    expect(csp.get('style-src-elem')).toEqual(["'self'", "'unsafe-inline'"]);
    expect(csp.get('style-src-attr')).toEqual(["'none'"]);
  });

  it('locks down framing, base URI, forms, plugins and workers', () => {
    expect(csp.get('frame-ancestors')).toEqual(["'none'"]);
    expect(csp.get('base-uri')).toEqual(["'self'"]);
    expect(csp.get('form-action')).toEqual(["'self'"]);
    expect(csp.get('object-src')).toEqual(["'none'"]);
    expect(csp.get('worker-src')).toEqual(["'self'"]);
    expect(csp.get('img-src')).toEqual(["'self'", 'data:']);
    expect(csp.get('connect-src')).toEqual(["'self'"]);
  });

  it('adds upgrade-insecure-requests only for production', () => {
    expect(buildCsp({ production: true })).toContain('upgrade-insecure-requests');
    expect(buildCsp()).not.toContain('upgrade-insecure-requests');
  });
});

describe('Response headers (FE-9.02)', () => {
  it('sends the transport and isolation headers on every response', () => {
    const headers = headersFor(APP, '/');
    expect(headers['Strict-Transport-Security']).toMatch(/^max-age=\d{7,}; includeSubDomains/);
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['Cross-Origin-Opener-Policy']).toBe('same-origin');
    expect(headers['Cross-Origin-Resource-Policy']).toBe('same-origin');
    expect(headers['X-Frame-Options']).toBe('DENY');
  });

  it('turns camera and microphone off everywhere and geolocation on for the delivery PWA only', () => {
    for (const path of ['/', '/orders', '/delivery', '/delivery/stops/1']) {
      const policy = headersFor(APP, path)['Permissions-Policy'] ?? '';
      expect(policy, path).toContain('camera=()');
      expect(policy, path).toContain('microphone=()');
    }
    expect(headersFor(APP, '/')['Permissions-Policy']).toContain('geolocation=()');
    const delivery = headersFor(APP, '/delivery/stops/1')['Permissions-Policy'];
    if (HAS_DELIVERY_PWA) {
      expect(delivery).toContain('geolocation=(self)');
      expect(headersFor(APP, '/deliveries-report')['Permissions-Policy']).toContain(
        'geolocation=()',
      );
    } else {
      expect(delivery).toContain('geolocation=()');
    }
  });

  it('has an nginx snippet for every app that matches deploy/headers.json', () => {
    expect(APP_NAMES).toContain(APP);
    for (const [name, content] of Object.entries(nginxFiles())) {
      const file = resolve(deploy, name);
      expect(existsSync(file), `${name} exists (run pnpm headers:build)`).toBe(true);
      expect(readFileSync(file, 'utf8'), `${name} is current (run pnpm headers:build)`).toBe(
        content,
      );
    }
  });
});

describe('No inline code in the HTML (strict CSP)', () => {
  it('detects what a strict CSP would block', () => {
    expect(findInlineCode('<script>alert(1)</script>').map((f) => f.kind)).toEqual([
      'inline-script',
    ]);
    expect(findInlineCode('<script type="module">import("/x")</script>')).toHaveLength(1);
    expect(findInlineCode('<a href="javascript:void(0)">x</a>').map((f) => f.kind)).toEqual([
      'javascript-url',
    ]);
    expect(findInlineCode('<button onclick="go()">x</button>').map((f) => f.kind)).toEqual([
      'event-handler',
    ]);
    expect(findInlineCode('<div style="color:red">x</div>').map((f) => f.kind)).toEqual([
      'style-attribute',
    ]);
  });

  it('accepts external scripts and data blocks', () => {
    expect(findInlineCode('<script type="module" src="/a.js"></script>')).toEqual([]);
    expect(findInlineCode('<script type="application/json">{"a":1}</script>')).toEqual([]);
  });

  it('index.html (source) has no inline script, handler, javascript: URL or style attribute', () => {
    expect(findInlineCode(readFileSync(resolve(root, 'index.html'), 'utf8'))).toEqual([]);
  });

  // Needs `pnpm build` first; the CI order (build, then the check) is in README "Security headers".
  it.skipIf(!existsSync(resolve(root, 'dist/index.html')))(
    'dist/index.html (production build) has no inline script, handler, javascript: URL or style attribute',
    () => {
      const html = readFileSync(resolve(root, 'dist/index.html'), 'utf8');
      expect(html).toContain('<script type="module" crossorigin src="/assets/');
      expect(findInlineCode(html)).toEqual([]);
    },
  );
});
