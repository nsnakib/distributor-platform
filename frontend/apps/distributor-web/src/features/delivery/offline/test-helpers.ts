import Dexie from 'dexie';
import { createDexieStore } from './dexie-store';
import type { DeliveryStore, NewAction } from './types';

let counter = 0;

/** A fresh Dexie store on fake-indexeddb with its own database name. */
export const openTestStore = (): { store: DeliveryStore; name: string } => {
  counter += 1;
  const name = `delivery-test-${counter}-${Math.random().toString(36).slice(2)}`;
  return { store: createDexieStore(name), name };
};

export const deleteTestDatabase = (name: string) => Dexie.delete(name);

export const confirmAction = (stopId = 'del-1', tripId = 'trip-1'): NewAction => ({
  type: 'CONFIRM',
  stopId,
  tripId,
  payload: {
    lines: [{ orderLineId: 'line-1', deliveredBase: 48, shortBase: 0, refusedBase: 0 }],
  },
});

export const failAction = (stopId = 'del-2', tripId = 'trip-1'): NewAction => ({
  type: 'FAIL',
  stopId,
  tripId,
  payload: { reason: 'SHOP_CLOSED' },
});
