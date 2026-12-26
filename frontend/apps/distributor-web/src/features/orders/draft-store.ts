import type { OrderDraft } from './order-draft';

/** Where the half-built order of a sales rep lives on the device (D47). */
export interface DraftStore {
  load: (key: string) => Promise<OrderDraft | undefined>;
  save: (key: string, draft: OrderDraft) => Promise<void>;
  remove: (key: string) => Promise<void>;
}

/** Used when IndexedDB is not available (private mode, old browsers) and in tests. */
export const createMemoryDraftStore = (): DraftStore => {
  const drafts = new Map<string, OrderDraft>();
  return {
    load: (key) => Promise.resolve(drafts.get(key)),
    save: (key, draft) => {
      drafts.set(key, structuredClone(draft));
      return Promise.resolve();
    },
    remove: (key) => {
      drafts.delete(key);
      return Promise.resolve();
    },
  };
};

const DB_NAME = 'distributor-drafts';
const STORE = 'order-drafts';

const requestResult = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });

const transactionDone = (transaction: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB failed'));
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB aborted'));
  });

/** One object store, keyed by tenant and user, holding one draft per key. */
export const createIndexedDbDraftStore = (factory: IDBFactory): DraftStore => {
  let opened: Promise<IDBDatabase> | undefined;
  const open = (): Promise<IDBDatabase> => {
    opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = factory.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE))
          request.result.createObjectStore(STORE);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('IndexedDB could not be opened'));
      request.onblocked = () => reject(new Error('IndexedDB is blocked'));
    });
    return opened;
  };
  return {
    load: async (key) => {
      const db = await open();
      const value: unknown = await requestResult(db.transaction(STORE).objectStore(STORE).get(key));
      return value === undefined ? undefined : (value as OrderDraft);
    },
    save: async (key, draft) => {
      const db = await open();
      const transaction = db.transaction(STORE, 'readwrite');
      transaction.objectStore(STORE).put(draft, key);
      await transactionDone(transaction);
    },
    remove: async (key) => {
      const db = await open();
      const transaction = db.transaction(STORE, 'readwrite');
      transaction.objectStore(STORE).delete(key);
      await transactionDone(transaction);
    },
  };
};

let active: DraftStore | undefined;

/** The store of this device: IndexedDB when the browser has it, memory otherwise. */
export const getDraftStore = (): DraftStore => {
  active ??=
    typeof indexedDB === 'undefined'
      ? createMemoryDraftStore()
      : createIndexedDbDraftStore(indexedDB);
  return active;
};

/** Replace the store (tests); `undefined` goes back to the default. */
export const setDraftStore = (store: DraftStore | undefined): void => {
  active = store;
};
