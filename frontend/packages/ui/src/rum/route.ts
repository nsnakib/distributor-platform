/**
 * Route templates for RUM (FE-9.02): `/orders/:id`, never `/orders/0b1c...`. Only the route table
 * of the app is ever reported, so ids, search strings, hashes and typed-in garbage paths cannot
 * leak into the metrics.
 */

/** The part of a React Router `RouteObject` this needs (the router itself is not imported). */
export interface RouteLike {
  path?: string | undefined;
  index?: boolean | undefined;
  children?: readonly RouteLike[] | undefined;
}

/** Every full path pattern of a route tree: `/`, `/orders`, `/orders/:id`, ... */
export const flattenRoutePatterns = (routes: readonly RouteLike[], parent = ''): string[] => {
  const patterns: string[] = [];
  for (const route of routes) {
    const own = route.path?.replace(/^\/+|\/+$/g, '') ?? '';
    const full = own.startsWith('*') && !parent ? '/*' : `${parent}/${own}`.replace(/\/+/g, '/');
    const here = full.length > 1 ? full.replace(/\/$/, '') : full;
    if (route.index || route.path !== undefined) patterns.push(here === '' ? '/' : here);
    if (route.children)
      patterns.push(...flattenRoutePatterns(route.children, here === '/' ? '' : here));
  }
  return [...new Set(patterns)];
};

export const UNMATCHED_ROUTE = 'unmatched';

const segmentsOf = (path: string): string[] => path.split('/').filter(Boolean);

/** Score of `pattern` for `segments`: -1 for no match, else the number of static segments hit. */
const score = (pattern: string, segments: string[]): number => {
  const parts = segmentsOf(pattern);
  let hits = 0;
  for (const [index, part] of parts.entries()) {
    if (part === '*') return hits;
    const actual = segments[index];
    if (actual === undefined) return -1;
    if (part.startsWith(':')) continue;
    if (part !== actual) return -1;
    hits += 1;
  }
  return parts.length === segments.length ? hits : -1;
};

/** The most specific known pattern for a URL path, or `unmatched`. Query and hash are ignored. */
export const routeTemplate = (pathname: string, patterns: readonly string[]): string => {
  const segments = segmentsOf(pathname.split(/[?#]/)[0] ?? '');
  let best: { pattern: string; points: number } | null = null;
  for (const pattern of patterns) {
    const points = score(pattern, segments);
    if (points >= 0 && (!best || points > best.points)) best = { pattern, points };
  }
  return best?.pattern ?? UNMATCHED_ROUTE;
};
