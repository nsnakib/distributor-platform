import { ImportType, ImportTypeSlug } from '@distributor/api-client';

/**
 * The upload and template URLs use a lower-case slug (`price-lists`) while jobs and filters use
 * the enum (`PRICE_LISTS`); this is the mapping between them (contract inconsistency, see README).
 */
export const IMPORT_TYPES = [
  { type: ImportType.CATEGORIES, slug: ImportTypeSlug.categories },
  { type: ImportType.PRODUCTS, slug: ImportTypeSlug.products },
  { type: ImportType.RETAILERS, slug: ImportTypeSlug.retailers },
  { type: ImportType.ROUTES, slug: ImportTypeSlug.routes },
  { type: ImportType.PRICE_LISTS, slug: ImportTypeSlug['price-lists'] },
] as const;

export const slugOf = (type: ImportType): ImportTypeSlug =>
  IMPORT_TYPES.find((entry) => entry.type === type)?.slug ?? ImportTypeSlug.products;

/** Not finished yet: the screen keeps polling. */
export const isActiveImport = (status: string): boolean =>
  status === 'QUEUED' || status === 'VALIDATING';

/** Poll after 1 s, 2 s, 5 s, then every 5 s (FE-2.04). `fetchCount` is the number of polls so far. */
export const POLL_DELAYS_MS = [1000, 2000, 5000] as const;
export const pollDelay = (fetchCount: number): number =>
  POLL_DELAYS_MS[Math.min(Math.max(fetchCount - 1, 0), POLL_DELAYS_MS.length - 1)] ?? 5000;

/** Save text or a blob the browser way: a temporary link. */
export const saveFile = (content: string | Blob, fileName: string, mime = 'text/csv') => {
  const blob =
    typeof content === 'string' ? new Blob([content], { type: `${mime};charset=utf-8` }) : content;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
};
