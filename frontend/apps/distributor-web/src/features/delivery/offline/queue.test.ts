import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { dispatchedTrip } from '../../../../test/delivery-fixtures';
import { createDexieStore } from './dexie-store';
import { confirmAction, deleteTestDatabase, failAction, openTestStore } from './test-helpers';

const opened: string[] = [];
const open = () => {
  const result = openTestStore();
  opened.push(result.name);
  return result;
};
afterEach(async () => {
  for (const name of opened.splice(0)) await deleteTestDatabase(name);
});

describe('delivery action queue (FE-6.01)', () => {
  it('creates a key once per action and numbers the actions in the order they were tapped', async () => {
    const { store } = open();
    const first = await store.enqueue(confirmAction(), new Date('2026-12-16T05:00:00Z'));
    const second = await store.enqueue(failAction(), new Date('2026-12-16T05:10:00Z'));

    expect(first.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(second.idempotencyKey).not.toBe(first.idempotencyKey);
    expect([first.sequence, second.sequence]).toEqual([1, 2]);
    expect(first).toMatchObject({
      status: 'queued',
      attempts: 0,
      occurredAt: '2026-12-16T05:00:00.000Z',
    });
    const listed = await store.listActions();
    expect(listed.map((action) => action.idempotencyKey)).toEqual([
      first.idempotencyKey,
      second.idempotencyKey,
    ]);
    store.close();
  });

  it('keeps the queue, the keys and the counter across a restart of the app', async () => {
    const { store, name } = open();
    const first = await store.enqueue(confirmAction());
    store.close();

    const reopened = createDexieStore(name);
    const second = await reopened.enqueue(failAction());
    const listed = await reopened.listActions();

    expect(listed.map((action) => action.idempotencyKey)).toEqual([
      first.idempotencyKey,
      second.idempotencyKey,
    ]);
    expect(second.sequence).toBe(first.sequence + 1);
    reopened.close();
  });

  it('never reuses a sequence number, even after the earlier actions were removed', async () => {
    const { store } = open();
    const first = await store.enqueue(confirmAction());
    await store.removeActions([first.idempotencyKey]);
    const second = await store.enqueue(failAction());
    expect(second.sequence).toBe(2);
    store.close();
  });

  it('hands out batches in sequence order and marks them as sending', async () => {
    const { store } = open();
    const keys: string[] = [];
    for (let index = 0; index < 5; index += 1) {
      keys.push((await store.enqueue(confirmAction(`del-${index}`))).idempotencyKey);
    }

    const batch = await store.claimBatch(3);

    expect(batch.map((action) => action.idempotencyKey)).toEqual(keys.slice(0, 3));
    expect(batch.every((action) => action.status === 'sending')).toBe(true);
    // A second claim skips what is already being sent.
    const next = await store.claimBatch(10);
    expect(next.map((action) => action.idempotencyKey)).toEqual(keys.slice(3));
    store.close();
  });

  it('puts released actions back with the same key and counts the attempt', async () => {
    const { store } = open();
    const queued = await store.enqueue(confirmAction());
    await store.claimBatch(10);
    await store.release([queued.idempotencyKey]);

    const [again] = await store.listActions();
    expect(again).toMatchObject({
      idempotencyKey: queued.idempotencyKey,
      sequence: queued.sequence,
      status: 'queued',
      attempts: 1,
    });
    store.close();
  });

  it('forgets a crashed "sending" state when the app starts again', async () => {
    const { store } = open();
    await store.enqueue(confirmAction());
    await store.claimBatch(10);
    await store.resetSending();
    expect((await store.listActions()).map((action) => action.status)).toEqual(['queued']);
    store.close();
  });

  it('keeps a trip with queued actions when the trip list no longer has it', async () => {
    const { store } = open();
    await store.putTrips([dispatchedTrip(), dispatchedTrip({ id: 'trip-2', tripNo: 'TR-2' })]);
    await store.enqueue(confirmAction('del-1', 'trip-1'));

    await store.pruneTrips([]);

    expect((await store.listTrips()).map((trip) => trip.id)).toEqual(['trip-1']);
    store.close();
  });
});
