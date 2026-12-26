/** Tenant slug rule from API design 2.1. */
export const TENANT_SLUG_PATTERN = /^[a-z][a-z0-9-]{2,30}$/;

export type TenantSurface = 'app' | 'shop';

/**
 * Resolve the tenant from the host, the same way the backend does: `{tenant}.app.<domain>` for staff
 * and `{tenant}.shop.<domain>` for the retailer portal (locally `demo.app.localhost:5173`).
 */
export const parseTenantHost = (
  hostname: string,
): { slug: string; surface: TenantSurface } | null => {
  const [slug, surface] = hostname.toLowerCase().split('.');
  if (!slug || !TENANT_SLUG_PATTERN.test(slug)) return null;
  if (surface !== 'app' && surface !== 'shop') return null;
  return { slug, surface };
};

export const getTenantSlug = (): string | null =>
  typeof window === 'undefined' ? null : (parseTenantHost(window.location.hostname)?.slug ?? null);
