import 'fake-indexeddb/auto';
import {
  ApiError,
  type DeliverySyncRequest,
  type DeliverySyncResponse,
} from '@distributor/api-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applied,
  dispatchedTrip,
  invoice,
  rejected,
  serverDelivery,
  syncResponse,
} from '../../../../test/delivery-fixtures';
import { SyncEngine, toSyncAction } from './sync-engine';
import { confirmAction, deleteTestDatabase, failAction, openTestStore } from './test-helpers';
import type { DeliveryStore, QueuedAction } from './types';

type Send = (request: DeliverySyncRequest) => Promise<DeliverySyncResponse>;

let store: DeliveryStore;
let dbName: string;
let timers: { callback: () => void; ms: number }[];
let online: boolean;

beforeEach(() => {
  const opened = openTestStore();
  store = opened.store;
  dbName = opened.name;
  timers = [];
  online = true;
});
afterEach(async () => {
  store.close();
  await deleteTestDatabase(dbName);
});

const engineWith = (send: Send, extra: Partial<ConstructorParameters<typeof SyncEngine>[0]> = {}) =>
  new SyncEngine({
    store,
    send,
    deviceId: 'pwa-test',
    isOnline: () => online,
    now: () => new Date('2026-12-16T06:00:00Z'),
    backoff: { baseMs: 1000, maxMs: 8000 },
    jitter: () => 0,
    setTimer: (callback, ms) => {
      timers.push({ callback, ms });
      return timers.length;
    },
    clearTimer: () => undefined,
    target: null,
    ...extra,
  });

const networkError = () => ApiError.network(new TypeError('Failed to fetch'));

describe('SyncEngine results (FE-6.01)', () => {
  it('removes APPLIED actions, records them and the server state, and keeps the stable key', async () => {
    const confirm = await store.enqueue(confirmAction());
    const requests: DeliverySyncRequest[] = [];
    const engine = engineWith((request) => {
      requests.push(request);
      return Promise.resolve(
        syncResponse([
          applied(
            confirm.idempotencyKey,
            { id: 'del-1', status: 'DELIVERED' },
            { orderStatus: 'DELIVERED', invoice: invoice() },
          ),
        ]),
      );
    });

    await engine.trigger();

    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      deviceId: 'pwa-test',
      actions: [
        {
          idempotencyKey: confirm.idempotencyKey,
          sequence: confirm.sequence,
          type: 'CONFIRM',
          deliveryId: 'del-1',
          occurredAt: confirm.occurredAt,
        },
      ],
    });
    expect(await store.listActions()).toEqual([]);
    expect((await store.listHistory()).map((entry) => entry.outcome)).toEqual(['APPLIED']);
    const [state] = await store.listStopStates();
    expect(state).toMatchObject({
      id: 'del-1',
      status: 'DELIVERED',
      orderStatus: 'DELIVERED',
      invoice: { invoiceNo: 'INV-000501' },
    });
    expect(engine.getSnapshot()).toMatchObject({
      syncing: false,
      failing: false,
      lastSyncedAt: '2026-12-16T06:00:00.000Z',
    });
    expect(await store.getLastSyncedAt()).toBe('2026-12-16T06:00:00.000Z');
  });

  it('treats DUPLICATE like APPLIED: the server already has it', async () => {
    const confirm = await store.enqueue(confirmAction());
    const engine = engineWith(() =>
      Promise.resolve(
        syncResponse([
          {
            ...applied(confirm.idempotencyKey, { id: 'del-1', status: 'DELIVERED', version: 3 }),
            outcome: 'DUPLICATE',
          },
        ]),
      ),
    );
    await engine.trigger();
    expect(await store.listActions()).toEqual([]);
    expect((await store.listHistory()).map((entry) => entry.outcome)).toEqual(['DUPLICATE']);
    expect(await store.listConflicts()).toEqual([]);
  });

  it('refreshes the cached delivery after a confirm so corrected free lines are known', async () => {
    const confirm = await store.enqueue(confirmAction());
    const refresh = vi.fn().mockResolvedValue(serverDelivery());
    const engine = engineWith(
      () =>
        Promise.resolve(
          syncResponse([
            applied(confirm.idempotencyKey, { id: 'del-1', status: 'PARTIALLY_DELIVERED' }),
          ]),
        ),
      { refreshDelivery: refresh },
    );
    await engine.trigger();

    expect(refresh).toHaveBeenCalledWith('del-1');
    const cached = await store.getDelivery('del-1');
    expect(cached?.data.lines.find((line) => line.isFree)?.deliveredBase).toBe(3);
  });

  it('drops a REJECTED action, keeps a notice with the problem title and takes the server state', async () => {
    await store.putTrips([dispatchedTrip()]);
    const confirm = await store.enqueue(confirmAction());
    const refresh = vi
      .fn()
      .mockResolvedValue(serverDelivery({ status: 'DELIVERED', orderStatus: 'DELIVERED' }));
    const engine = engineWith(
      () =>
        Promise.resolve(
          syncResponse([
            rejected(
              confirm.idempotencyKey,
              'DELIVERY_INVALID_TRANSITION',
              'Delivery already resolved',
              {
                id: 'del-1',
                status: 'DELIVERED',
                tripId: 'trip-1',
              },
            ),
          ]),
        ),
      { refreshDelivery: refresh },
    );

    await engine.trigger();

    expect(await store.listActions()).toEqual([]);
    const [notice] = await store.listConflicts();
    expect(notice).toMatchObject({
      id: confirm.idempotencyKey,
      type: 'CONFIRM',
      stopId: 'del-1',
      stopLabel: 'Rahman General Store · SO-000123',
      problemCode: 'DELIVERY_INVALID_TRANSITION',
      problemTitle: 'Delivery already resolved',
    });
    const [state] = await store.listStopStates();
    expect(state).toMatchObject({ id: 'del-1', status: 'DELIVERED' });
    expect((await store.getDelivery('del-1'))?.data.status).toBe('DELIVERED');
    expect(await store.listHistory()).toEqual([]);
    // Nothing keeps failing: a refusal is an answer.
    expect(engine.getSnapshot().failing).toBe(false);
    expect(timers).toHaveLength(0);
  });

  it('keeps a RETRY action queued with the same key and retries with growing delays', async () => {
    const confirm = await store.enqueue(confirmAction());
    const fail = await store.enqueue(failAction());
    const sent: string[][] = [];
    const engine = engineWith((request) => {
      sent.push(request.actions.map((action) => action.idempotencyKey));
      return Promise.resolve(
        syncResponse([
          applied(fail.idempotencyKey, { id: 'del-2', status: 'FAILED' }),
          {
            idempotencyKey: confirm.idempotencyKey,
            outcome: 'RETRY',
            httpStatus: 503,
          },
        ]),
      );
    });

    await engine.trigger();
    const [left] = await store.listActions();
    expect(left).toMatchObject({
      idempotencyKey: confirm.idempotencyKey,
      status: 'queued',
      attempts: 1,
    });
    expect(timers.map((timer) => timer.ms)).toEqual([1000]);
    expect(engine.getSnapshot().failing).toBe(true);

    timers[0]?.callback();
    await engine.trigger().catch(() => undefined);
    await vi.waitFor(() => expect(sent).toHaveLength(3));
    expect(sent[1]).toEqual([confirm.idempotencyKey]);
    expect(sent[0]).toEqual([confirm.idempotencyKey, fail.idempotencyKey]);
    // The delays double: 1 s, 2 s, ... capped at the maximum.
    expect(timers.map((timer) => timer.ms).slice(0, 3)).toEqual([1000, 2000, 4000]);
  });

  it('keeps everything queued when the network fails, then sends it once back online', async () => {
    const first = await store.enqueue(confirmAction());
    const second = await store.enqueue(failAction());
    let calls = 0;
    const seen: string[][] = [];
    const engine = engineWith((request) => {
      calls += 1;
      seen.push(request.actions.map((action) => action.idempotencyKey));
      if (calls === 1) return Promise.reject(networkError());
      return Promise.resolve(
        syncResponse([
          applied(first.idempotencyKey, { id: 'del-1', status: 'DELIVERED' }),
          applied(second.idempotencyKey, { id: 'del-2', status: 'FAILED' }),
        ]),
      );
    });

    await engine.trigger();
    expect((await store.listActions()).map((action) => action.status)).toEqual([
      'queued',
      'queued',
    ]);
    expect(timers).toHaveLength(1);

    await engine.trigger();
    expect(await store.listActions()).toEqual([]);
    // The retry carries exactly the same keys.
    expect(seen[1]).toEqual(seen[0]);
  });

  it('does not send while offline or signed out', async () => {
    await store.enqueue(confirmAction());
    const send = vi.fn<Send>();
    online = false;
    let signedIn = false;
    const engine = engineWith(send, { canSend: () => signedIn });

    await engine.trigger();
    online = true;
    await engine.trigger();
    expect(send).not.toHaveBeenCalled();

    signedIn = true;
    send.mockResolvedValue(syncResponse([]));
    await engine.trigger();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('syncs when the browser fires "online"', async () => {
    const target = new EventTarget();
    await store.enqueue(confirmAction());
    online = false;
    const send = vi.fn<Send>().mockResolvedValue(syncResponse([]));
    const engine = engineWith(send, { target });
    engine.start();
    // Let the start-up sync (offline, so it sends nothing) finish first.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(send).not.toHaveBeenCalled();

    online = true;
    target.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    engine.stop();
  });
});

describe('SyncEngine batching and single flight', () => {
  it('never runs two syncs at the same time and picks up actions queued meanwhile', async () => {
    const first = await store.enqueue(confirmAction());
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const seen: string[][] = [];
    let running = 0;
    let maxRunning = 0;
    const engine = engineWith(async (request) => {
      running += 1;
      maxRunning = Math.max(maxRunning, running);
      seen.push(request.actions.map((action) => action.idempotencyKey));
      await gate;
      running -= 1;
      return syncResponse(
        request.actions.map((action) =>
          applied(action.idempotencyKey, { id: action.deliveryId ?? 'del-1', status: 'DELIVERED' }),
        ),
      );
    });

    const a = engine.trigger();
    const b = engine.trigger();
    const second = await store.enqueue(failAction());
    const c = engine.trigger();
    release();
    await Promise.all([a, b, c]);

    expect(maxRunning).toBe(1);
    expect(seen).toEqual([[first.idempotencyKey], [second.idempotencyKey]]);
    expect(await store.listActions()).toEqual([]);
  });

  it('splits a long queue into batches of at most 100, in sequence order', async () => {
    const keys: string[] = [];
    for (let index = 0; index < 250; index += 1) {
      keys.push((await store.enqueue(confirmAction(`del-${index}`))).idempotencyKey);
    }
    const sizes: number[] = [];
    const order: string[] = [];
    const engine = engineWith((request) => {
      sizes.push(request.actions.length);
      order.push(...request.actions.map((action) => action.idempotencyKey));
      return Promise.resolve(
        syncResponse(
          request.actions.map((action) =>
            applied(action.idempotencyKey, { id: action.deliveryId ?? '', status: 'DELIVERED' }),
          ),
        ),
      );
    });

    await engine.trigger();

    expect(sizes).toEqual([100, 100, 50]);
    expect(order).toEqual(keys);
    expect(await store.listActions()).toEqual([]);
  }, 30_000);

  it('splits a batch the server refuses as a whole and drops one action it refuses alone', async () => {
    const good = await store.enqueue(confirmAction('del-1'));
    const bad = await store.enqueue(confirmAction('del-bad'));
    const engine = engineWith((request) => {
      if (request.actions.some((action) => action.deliveryId === 'del-bad')) {
        return Promise.reject(
          new ApiError(
            400,
            {
              type: 'about:blank',
              title: 'Bad request',
              status: 400,
              code: 'VALIDATION_FAILED',
              requestId: 'r',
            },
            new Headers(),
          ),
        );
      }
      return Promise.resolve(
        syncResponse([applied(good.idempotencyKey, { id: 'del-1', status: 'DELIVERED' })]),
      );
    });

    await engine.trigger();

    expect(await store.listActions()).toEqual([]);
    expect((await store.listConflicts()).map((notice) => notice.id)).toEqual([bad.idempotencyKey]);
    expect((await store.listHistory()).map((entry) => entry.idempotencyKey)).toEqual([
      good.idempotencyKey,
    ]);
  });
});

describe('toSyncAction', () => {
  const base = {
    idempotencyKey: 'k-1',
    sequence: 7,
    occurredAt: '2026-12-16T05:00:00.000Z',
    stopId: 'del-1',
    tripId: 'trip-1',
    status: 'queued',
    attempts: 0,
    createdAt: '2026-12-16T05:00:00.000Z',
  } as const;

  it('maps a collection without a delivery id and with the trip', () => {
    const action: QueuedAction = {
      ...base,
      type: 'COLLECT',
      payload: {
        retailerId: 'ret-1',
        amount: { amountMinor: 50000, currency: 'BDT' },
        method: 'CHEQUE',
        reference: 'CHQ-42',
      },
    };
    expect(toSyncAction(action)).toEqual({
      idempotencyKey: 'k-1',
      sequence: 7,
      type: 'COLLECT',
      occurredAt: '2026-12-16T05:00:00.000Z',
      retailerId: 'ret-1',
      amount: { amountMinor: 50000, currency: 'BDT' },
      method: 'CHEQUE',
      reference: 'CHQ-42',
      tripId: 'trip-1',
    });
  });

  it('maps fail and return like their endpoints', () => {
    expect(
      toSyncAction({
        ...base,
        type: 'FAIL',
        payload: { reason: 'SHOP_CLOSED', note: 'Shutters down' },
      }),
    ).toMatchObject({ deliveryId: 'del-1', reason: 'SHOP_CLOSED', note: 'Shutters down' });
    expect(
      toSyncAction({
        ...base,
        type: 'RETURN',
        payload: {
          reason: 'Expired',
          lines: [
            { orderLineId: 'line-1', quantityBase: 2, condition: 'DAMAGED', reason: 'Expired' },
          ],
        },
      }),
    ).toMatchObject({
      deliveryId: 'del-1',
      reason: 'Expired',
      lines: [{ orderLineId: 'line-1', quantityBase: 2, condition: 'DAMAGED' }],
    });
  });
});
