import { authSession, getDelivery, syncDeliveries } from '@distributor/api-client';
import { createDexieStore } from './dexie-store';
import { getDeviceId } from './device';
import { SyncEngine } from './sync-engine';
import type { DeliveryStore, NewAction, QueuedAction } from './types';

export interface DeliveryRuntime {
  store: DeliveryStore;
  engine: SyncEngine;
  deviceId: string;
  /** Queue an action and start a sync: what every button of the stop screen calls. */
  enqueue: (action: NewAction) => Promise<QueuedAction>;
  dispose: () => void;
}

export interface RuntimeOptions {
  store?: DeliveryStore;
  engine?: (store: DeliveryStore, deviceId: string) => SyncEngine;
}

export const createDeliveryRuntime = (options: RuntimeOptions = {}): DeliveryRuntime => {
  const store = options.store ?? createDexieStore();
  const deviceId = getDeviceId();
  const engine =
    options.engine?.(store, deviceId) ??
    new SyncEngine({
      store,
      deviceId,
      send: async (request) => (await syncDeliveries(request)).data,
      refreshDelivery: async (id) => (await getDelivery(id)).data,
      canSend: () => authSession.getSnapshot().status === 'authenticated',
    });
  // A sign-in (or the silent refresh finishing) is a reason to send what is waiting.
  let signedIn = authSession.getSnapshot().status === 'authenticated';
  const unsubscribe = authSession.subscribe(() => {
    const now = authSession.getSnapshot().status === 'authenticated';
    if (now && !signedIn) void engine.trigger();
    signedIn = now;
  });
  return {
    store,
    engine,
    deviceId,
    enqueue: async (action) => {
      const queued = await store.enqueue(action);
      void engine.trigger();
      return queued;
    },
    dispose: () => {
      unsubscribe();
      engine.stop();
      store.close();
    },
  };
};

let current: DeliveryRuntime | null = null;

/** The one runtime of this tab, created on first use. */
export const getDeliveryRuntime = (): DeliveryRuntime => {
  current ??= createDeliveryRuntime();
  return current;
};

/** Use this runtime from now on (tests bring their own store); the previous one is closed. */
export const installDeliveryRuntime = (runtime: DeliveryRuntime): void => {
  current?.dispose();
  current = runtime;
};

/** Close the runtime so the next `getDeliveryRuntime` starts fresh (tests, sign-out of a device). */
export const resetDeliveryRuntime = (): void => {
  current?.dispose();
  current = null;
};

/** App start: sync whatever is waiting from an earlier session (FE-6.01). */
export const startDeliverySync = (): void => {
  if (typeof indexedDB === 'undefined') return;
  getDeliveryRuntime().engine.start();
};
