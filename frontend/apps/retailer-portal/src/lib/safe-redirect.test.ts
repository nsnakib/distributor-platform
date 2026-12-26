import { describe, expect, it } from 'vitest';
import { loginPathFor, safeNextPath } from './safe-redirect';

describe('safeNextPath', () => {
  it.each(['/orders', '/orders?status=DELIVERED', '/'])('keeps the in-app path %s', (path) => {
    expect(safeNextPath(path)).toBe(path);
  });

  it.each([
    null,
    undefined,
    '',
    'orders',
    '//evil.example',
    '/\\evil.example',
    'https://evil.example',
    'javascript:alert(1)',
  ])('falls back for %s', (value) => {
    expect(safeNextPath(value)).toBe('/');
  });

  it('uses the given fallback', () => {
    expect(safeNextPath('//x', '/catalogue')).toBe('/catalogue');
  });
});

describe('loginPathFor', () => {
  it('keeps the wanted page, encoded', () => {
    expect(loginPathFor({ pathname: '/orders', search: '?status=DELIVERED' })).toBe(
      '/login?next=%2Forders%3Fstatus%3DDELIVERED',
    );
  });

  it('adds nothing for the home page', () => {
    expect(loginPathFor({ pathname: '/', search: '' })).toBe('/login');
  });
});
