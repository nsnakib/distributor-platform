import { flattenRoutePatterns, routeTemplate } from '@distributor/ui/rum';
import { describe, expect, it } from 'vitest';
import { routes } from './router';

describe('staff app route templates for RUM (FE-9.02)', () => {
  const patterns = flattenRoutePatterns(routes);

  it('reports a template, never the id or a typed-in path', () => {
    expect(patterns).toEqual(
      expect.arrayContaining(['/delivery', '/delivery/stops/:id', '/master/products/:id']),
    );
    expect(routeTemplate('/master/products/0b1c2d3e-1111-2222', patterns)).toBe(
      '/master/products/:id',
    );
    expect(routeTemplate('/master/products/new', patterns)).toBe('/master/products/new');
    expect(routeTemplate('/delivery/stops/abc?x=1', patterns)).toBe('/delivery/stops/:id');
    expect(routeTemplate('/somebody/private', patterns)).not.toContain('private');
  });
});
