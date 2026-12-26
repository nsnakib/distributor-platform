import type { TripRetailer } from '@distributor/api-client';
import { describe, expect, it } from 'vitest';
import {
  addressLines,
  changedTripFields,
  isIsoDate,
  orderLabel,
  todayIso,
  withoutOrders,
} from './trip-logic';

const retailer = (overrides: Partial<TripRetailer> = {}): TripRetailer => ({
  id: 'r1',
  name: 'Rahman General Store',
  phone: '+8801711000000',
  addressLine1: '12 Main Road',
  addressLine2: null,
  city: 'Dhaka',
  region: null,
  postalCode: '1216',
  ...overrides,
});

describe('todayIso and isIsoDate', () => {
  it('formats the local date with leading zeros', () => {
    expect(todayIso(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(todayIso(new Date(2026, 11, 31, 0, 0))).toBe('2026-12-31');
    expect(isIsoDate('2026-12-31')).toBe(true);
    expect(isIsoDate('31/12/2026')).toBe(false);
  });
});

describe('addressLines', () => {
  it('keeps only the parts that exist', () => {
    expect(addressLines(retailer())).toEqual(['12 Main Road', '1216 Dhaka']);
    expect(addressLines(retailer({ addressLine1: null, city: null, postalCode: null }))).toEqual(
      [],
    );
    expect(addressLines(retailer({ addressLine2: 'Block C', region: 'Dhaka Division' }))).toEqual([
      '12 Main Road',
      'Block C',
      '1216 Dhaka',
      'Dhaka Division',
    ]);
  });
});

describe('withoutOrders and orderLabel', () => {
  it('removes the named orders and keeps the order of the rest', () => {
    expect(withoutOrders(['a', 'b', 'c', 'd'], ['c', 'a', 'zzz'])).toEqual(['b', 'd']);
    expect(withoutOrders(['a'], ['a'])).toEqual([]);
  });

  it('falls back to a short id for an unknown order', () => {
    const labels = new Map([['ord-1', 'SO-000123']]);
    expect(orderLabel(labels, 'ord-1')).toBe('SO-000123');
    expect(orderLabel(labels, '0193e0d2-5b1a-7c3e')).toBe('0193e0d2');
  });
});

describe('changedTripFields', () => {
  const trip = { driverId: 'u1', tripDate: '2026-12-16', vehicleNote: 'Van 1' };

  it('is null when nothing changed', () => {
    expect(
      changedTripFields(trip, { driverId: 'u1', tripDate: '2026-12-16', vehicleNote: ' Van 1 ' }),
    ).toBeNull();
  });

  it('contains only the changed fields and clears a note with null', () => {
    expect(
      changedTripFields(trip, { driverId: 'u2', tripDate: '2026-12-16', vehicleNote: 'Van 1' }),
    ).toEqual({
      driverId: 'u2',
    });
    expect(
      changedTripFields(trip, { driverId: 'u1', tripDate: '2026-12-17', vehicleNote: '' }),
    ).toEqual({
      tripDate: '2026-12-17',
      vehicleNote: null,
    });
    expect(
      changedTripFields(
        { ...trip, vehicleNote: null },
        { driverId: 'u1', tripDate: '2026-12-16', vehicleNote: '' },
      ),
    ).toBeNull();
  });
});
