import { describe, expect, it } from 'vitest';
import { createIndexedDbDraftStore } from './draft-store';
import { newDraft } from './order-draft';

/** Just enough of IndexedDB for the store: one database, one object store, async requests. */
const fakeFactory = () => {
  const data = new Map<string, unknown>();
  const later = (run: () => void) => setTimeout(run, 0);
  const request = <T>(result: () => T) => {
    const req = {
      result: undefined as T | undefined,
      error: null,
      onsuccess: null as (() => void) | null,
      onerror: null as (() => void) | null,
    };
    later(() => {
      req.result = result();
      req.onsuccess?.();
    });
    return req;
  };
  const objectStore = {
    get: (key: string) => request(() => data.get(key)),
    put: (value: unknown, key: string) => request(() => void data.set(key, structuredClone(value))),
    delete: (key: string) => request(() => void data.delete(key)),
  };
  const db = {
    objectStoreNames: { contains: () => data.size > 0 || created },
    createObjectStore: () => {
      created = true;
      return objectStore;
    },
    transaction: () => {
      const tx = {
        error: null,
        oncomplete: null as (() => void) | null,
        onerror: null,
        onabort: null,
        objectStore: () => objectStore,
      };
      later(() => later(() => tx.oncomplete?.()));
      return tx;
    },
  };
  let created = false;
  let opened = 0;
  const factory = {
    open: () => {
      opened += 1;
      const req = {
        result: db,
        error: null,
        onupgradeneeded: null as (() => void) | null,
        onsuccess: null as (() => void) | null,
        onerror: null,
        onblocked: null,
      };
      later(() => {
        req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
  };
  return { factory: factory as unknown as IDBFactory, data, opened: () => opened };
};

describe('IndexedDB draft store', () => {
  it('saves, loads and removes a draft, opening the database once', async () => {
    const fake = fakeFactory();
    const store = createIndexedDbDraftStore(fake.factory);
    const draft = { ...newDraft(), note: 'call first' };

    expect(await store.load('t:u')).toBeUndefined();
    await store.save('t:u', draft);
    expect(fake.data.has('t:u')).toBe(true);
    expect(await store.load('t:u')).toEqual(draft);
    await store.remove('t:u');
    expect(await store.load('t:u')).toBeUndefined();
    expect(fake.opened()).toBe(1);
  });
});
