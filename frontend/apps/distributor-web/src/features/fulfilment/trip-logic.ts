import type { TripRetailer, TripSummary, TripUpdate } from '@distributor/api-client';
import { mergePatch } from '../../lib/pagination';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const isIsoDate = (text: string): boolean => DATE.test(text);

/** Today as `YYYY-MM-DD` in the browser's time zone (the default trip date). */
export const todayIso = (now: Date = new Date()): string =>
  [
    String(now.getFullYear()).padStart(4, '0'),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');

/** The address lines of a stop, without the empty parts. */
export const addressLines = (retailer: TripRetailer): string[] => {
  const place = [retailer.postalCode, retailer.city].filter(Boolean).join(' ');
  return [retailer.addressLine1, retailer.addressLine2, place, retailer.region].filter(
    (part): part is string => typeof part === 'string' && part.trim() !== '',
  );
};

/** The ids that stay after taking `removed` out, in their original order. */
export const withoutOrders = (ids: readonly string[], removed: readonly string[]): string[] => {
  const gone = new Set(removed);
  return ids.filter((id) => !gone.has(id));
};

/** Order number for an id, or a short id when the order is not known to the screen. */
export const orderLabel = (labels: ReadonlyMap<string, string>, id: string): string =>
  labels.get(id) ?? id.slice(0, 8);

export interface TripFormValues {
  driverId: string;
  tripDate: string;
  vehicleNote: string;
}

/**
 * The merge patch for the fields the person changed, or `null` when nothing changed. A cleared
 * vehicle note is sent as `null` (JSON Merge Patch removes it).
 */
export const changedTripFields = (
  trip: Pick<TripSummary, 'driverId' | 'tripDate' | 'vehicleNote'>,
  values: TripFormValues,
): TripUpdate | null => {
  const patch: Record<string, unknown> = {};
  if (values.driverId !== trip.driverId) patch.driverId = values.driverId;
  if (values.tripDate !== trip.tripDate) patch.tripDate = values.tripDate;
  const note = values.vehicleNote.trim();
  if (note !== (trip.vehicleNote ?? '')) patch.vehicleNote = note === '' ? null : note;
  return Object.keys(patch).length === 0 ? null : mergePatch<TripUpdate>(patch);
};
