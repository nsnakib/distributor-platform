import { routeTemplate } from '@distributor/ui/rum';
import { describe, expect, it } from 'vitest';
import { portalPatterns } from './rum';

describe('portal route templates for RUM (FE-9.02)', () => {
  const patterns = portalPatterns();

  it('reads every route of the portal', () => {
    expect(patterns).toEqual(
      expect.arrayContaining(['/login', '/catalogue', '/cart', '/checkout', '/orders/:id']),
    );
  });

  it('reports a template, never the id or a typed-in path', () => {
    expect(routeTemplate('/orders/0b1c2d3e-1111-2222-3333-444455556666', patterns)).toBe(
      '/orders/:id',
    );
    expect(routeTemplate('/catalogue?q=cola#top', patterns)).toBe('/catalogue');
    expect(routeTemplate('/somebody/private', patterns)).not.toContain('private');
  });
});
