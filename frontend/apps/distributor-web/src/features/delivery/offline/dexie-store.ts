import type { Delivery, Trip } from '@distributor/api-client';
import Dexie, { type Table } from 'dexie';
import type {
  CachedDelivery,
  CachedTrip,
  ConflictNotice,
  DeliveryStore,
  DriverProfile,
  HistoryEntry,
  NewAction,
  QueuedAction,
  StopServerState,
} from './types';

interface MetaRow {
  key: string;
  value: unknown;
}

const SEQUENCE_KEY = 'nextSequence';
const PROFILE_KEY = 'profile';
const SYNCED_KEY = 'lastSyncedAt';

class DeliveryDatabase extends Dexie {
  trips!: Table<CachedTrip, string>;
  deliveries!: Table<CachedDelivery, string>;
  stopStates!: Table<StopServerState, string>;
  history!: Table<HistoryEntry, string>;
  actions!: Table<QueuedAction, string>;
  conflicts!: Table<ConflictNotice, string>;
  meta!: Table<MetaRow, string>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      trips: 'id',
      deliveries: 'id, tripId',
      stopStates: 'id, tripId',
      history: 'idempotencyKey, stopId, tripId',
      actions: 'idempotencyKey, &sequence, tripId',
      conflicts: 'id',
      meta: 'key',
    });
  }
}

/** The driver's phone storage: IndexedDB through Dexie (FE-6.01). */
export const createDexieStore = (name = 'distributor-delivery'): DeliveryStore => {
  const db = new DeliveryDatabase(name);
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  /** Run a write, then tell the screens. */
  const write = async <T>(operation: () => Promise<T>): Promise<T> => {
    const result = await operation();
    notify();
    return result;
  };
  const nowIso = () => new Date().toISOString();

  return {
    putTrips: (trips: readonly Trip[]) =>
      write(() =>
        db.trips.bulkPut(trips.map((data) => ({ id: data.id, data, cachedAt: nowIso() }))),
      ).then(() => undefined),
    listTrips: () => db.trips.toArray(),
    getTrip: (id) => db.trips.get(id),
    putDelivery: (delivery: Delivery) =>
      write(() =>
        db.deliveries.put({
          id: delivery.id,
          tripId: delivery.tripId,
          data: delivery,
          cachedAt: nowIso(),
        }),
      ).then(() => undefined),
    getDelivery: (id) => db.deliveries.get(id),
    listDeliveries: () => db.deliveries.toArray(),
    putStopState: (state) => write(() => db.stopStates.put(state)).then(() => undefined),
    listStopStates: () => db.stopStates.toArray(),
    addHistory: (entry) => write(() => db.history.put(entry)).then(() => undefined),
    listHistory: () => db.history.toArray(),

    enqueue: (action: NewAction, now = new Date()) =>
      write(() =>
        db.transaction('rw', db.actions, db.meta, async () => {
          const row = await db.meta.get(SEQUENCE_KEY);
          const sequence = typeof row?.value === 'number' ? row.value : 1;
          await db.meta.put({ key: SEQUENCE_KEY, value: sequence + 1 });
          const queued = {
            ...action,
            idempotencyKey: crypto.randomUUID(),
            sequence,
            occurredAt: now.toISOString(),
            status: 'queued',
            attempts: 0,
            createdAt: now.toISOString(),
          } as QueuedAction;
          await db.actions.add(queued);
          return queued;
        }),
      ),
    listActions: () => db.actions.orderBy('sequence').toArray(),
    claimBatch: (limit) =>
      write(() =>
        db.transaction('rw', db.actions, async () => {
          const batch = await db.actions
            .orderBy('sequence')
            .filter((action) => action.status === 'queued')
            .limit(limit)
            .toArray();
          const claimed = batch.map((action) => ({ ...action, status: 'sending' as const }));
          await db.actions.bulkPut(claimed);
          return claimed;
        }),
      ),
    release: (keys) =>
      write(() =>
        db.transaction('rw', db.actions, async () => {
          const rows = await db.actions.bulkGet([...keys]);
          const released: QueuedAction[] = [];
          for (const row of rows) {
            if (row) released.push({ ...row, status: 'queued', attempts: row.attempts + 1 });
          }
          await db.actions.bulkPut(released);
        }),
      ),
    removeActions: (keys) => write(() => db.actions.bulkDelete([...keys])),
    resetSending: () =>
      write(() =>
        db.actions
          .filter((action) => action.status === 'sending')
          .modify((action) => {
            action.status = 'queued';
          }),
      ).then(() => undefined),

    addConflict: (notice) => write(() => db.conflicts.put(notice)).then(() => undefined),
    listConflicts: async () =>
      (await db.conflicts.toArray()).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    dismissConflict: (id) => write(() => db.conflicts.delete(id)),

    getProfile: async () => {
      const row = await db.meta.get(PROFILE_KEY);
      return row?.value as DriverProfile | undefined;
    },
    setProfile: (profile) =>
      write(async () => {
        if (profile) await db.meta.put({ key: PROFILE_KEY, value: profile });
        else await db.meta.delete(PROFILE_KEY);
      }),
    getLastSyncedAt: async () => {
      const row = await db.meta.get(SYNCED_KEY);
      return typeof row?.value === 'string' ? row.value : null;
    },
    setLastSyncedAt: (value) =>
      write(() => db.meta.put({ key: SYNCED_KEY, value })).then(() => undefined),

    pruneTrips: (keep) =>
      write(() =>
        db.transaction(
          'rw',
          [db.trips, db.deliveries, db.stopStates, db.history, db.actions],
          async () => {
            const busy = new Set((await db.actions.toArray()).map((action) => action.tripId));
            const kept = new Set([...keep, ...busy]);
            const gone = (await db.trips.toCollection().primaryKeys()).filter(
              (id) => !kept.has(id),
            );
            await db.trips.bulkDelete(gone);
            for (const table of [db.deliveries, db.stopStates, db.history]) {
              await table.where('tripId').anyOf(gone).delete();
            }
          },
        ),
      ),

    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close: () => {
      listeners.clear();
      db.close();
    },
  };
};
