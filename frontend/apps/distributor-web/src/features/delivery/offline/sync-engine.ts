import {
  isApiError,
  type Delivery,
  type DeliverySyncAction,
  type DeliverySyncRequest,
  type DeliverySyncResponse,
  type DeliverySyncResult,
} from '@distributor/api-client';
import type { DeliveryStore, QueuedAction, StopServerState, SyncStatusSnapshot } from './types';

/** The server accepts at most this many actions in one batch (API design 6.13). */
export const MAX_BATCH = 100;

/** The action as the sync endpoint wants it (API design 7.6). */
export const toSyncAction = (action: QueuedAction): DeliverySyncAction => {
  const base = {
    idempotencyKey: action.idempotencyKey,
    sequence: action.sequence,
    type: action.type,
    occurredAt: action.occurredAt,
  };
  switch (action.type) {
    case 'CONFIRM':
      return {
        ...base,
        deliveryId: action.stopId,
        ...(action.payload.receivedBy ? { receivedBy: action.payload.receivedBy } : {}),
        lines: action.payload.lines.map((line) => ({
          orderLineId: line.orderLineId,
          deliveredBase: line.deliveredBase,
          shortBase: line.shortBase,
          refusedBase: line.refusedBase,
          ...(line.reason ? { reason: line.reason } : {}),
        })),
      };
    case 'FAIL':
      return {
        ...base,
        deliveryId: action.stopId,
        reason: action.payload.reason,
        ...(action.payload.note ? { note: action.payload.note } : {}),
      };
    case 'RETURN':
      return {
        ...base,
        deliveryId: action.stopId,
        ...(action.payload.reason ? { reason: action.payload.reason } : {}),
        lines: action.payload.lines.map((line) => ({
          orderLineId: line.orderLineId,
          quantityBase: line.quantityBase,
          condition: line.condition,
          ...(line.reason ? { reason: line.reason } : {}),
        })),
      };
    case 'COLLECT':
      return {
        ...base,
        retailerId: action.payload.retailerId,
        amount: action.payload.amount,
        method: action.payload.method,
        ...(action.payload.reference ? { reference: action.payload.reference } : {}),
        tripId: action.tripId,
      };
  }
};

export interface SyncEngineOptions {
  store: DeliveryStore;
  send: (request: DeliverySyncRequest) => Promise<DeliverySyncResponse>;
  /** Fetch a delivery to refresh the cache after a result (best effort). */
  refreshDelivery?: (id: string) => Promise<Delivery | undefined>;
  deviceId: string;
  isOnline?: () => boolean;
  /** False while the session is not signed in: a request would be refused and end the session. */
  canSend?: () => boolean;
  now?: () => Date;
  maxBatch?: number;
  /** Retry delays: `baseMs` doubling up to `maxMs`, plus up to `jitter()` of the delay. */
  backoff?: { baseMs: number; maxMs: number };
  jitter?: () => number;
  setTimer?: (callback: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  /** `online` events come from here (the window by default). */
  target?: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> | null;
}

/** Client errors that no retry of the same request can fix (not auth, timeout or rate limit). */
const isPermanentRefusal = (error: unknown): boolean =>
  isApiError(error) &&
  error.status >= 400 &&
  error.status < 500 &&
  ![401, 403, 408, 409, 425, 429].includes(error.status);

const STOP_LABEL_FALLBACK = '';

/**
 * Sends the offline queue to `POST /deliveries/sync` and applies the answer (FE-6.01).
 *
 * One request at a time (single flight); batches of up to 100 actions in sequence order; APPLIED
 * and DUPLICATE leave the queue; REJECTED is dropped with a notice for the driver and the stop is
 * refreshed from the server; RETRY and every transport failure keep the action queued, retried
 * with exponential backoff, on the `online` event and after each enqueue.
 */
export class SyncEngine {
  private readonly store: DeliveryStore;
  private readonly send: SyncEngineOptions['send'];
  private readonly refreshDelivery: NonNullable<SyncEngineOptions['refreshDelivery']>;
  private readonly deviceId: string;
  private readonly isOnline: () => boolean;
  private readonly canSend: () => boolean;
  private readonly now: () => Date;
  private readonly maxBatch: number;
  private readonly backoff: { baseMs: number; maxMs: number };
  private readonly jitter: () => number;
  private readonly setTimer: NonNullable<SyncEngineOptions['setTimer']>;
  private readonly clearTimer: NonNullable<SyncEngineOptions['clearTimer']>;
  private readonly target: SyncEngineOptions['target'];

  private snapshot: SyncStatusSnapshot = { syncing: false, lastSyncedAt: null, failing: false };
  private readonly listeners = new Set<() => void>();
  private running: Promise<void> | null = null;
  private rerun = false;
  private timer: unknown = null;
  private failures = 0;
  private started = false;
  private stopped = false;

  constructor(options: SyncEngineOptions) {
    this.store = options.store;
    this.send = options.send;
    this.refreshDelivery = options.refreshDelivery ?? (() => Promise.resolve(undefined));
    this.deviceId = options.deviceId;
    this.isOnline =
      options.isOnline ?? (() => typeof navigator === 'undefined' || navigator.onLine);
    this.canSend = options.canSend ?? (() => true);
    this.now = options.now ?? (() => new Date());
    this.maxBatch = Math.min(options.maxBatch ?? MAX_BATCH, MAX_BATCH);
    this.backoff = options.backoff ?? { baseMs: 2_000, maxMs: 60_000 };
    this.jitter = options.jitter ?? (() => Math.random() * 0.2);
    this.setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
    this.clearTimer =
      options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
    this.target = options.target === undefined ? globalThis.window : options.target;
  }

  // ---- state for the screens ------------------------------------------------------------------

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): SyncStatusSnapshot => this.snapshot;

  private update(patch: Partial<SyncStatusSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }

  // ---- lifecycle ------------------------------------------------------------------------------

  /** On app start: forget a crashed "sending", listen for `online`, and sync what is waiting. */
  start(): void {
    if (this.started) return;
    this.started = true;
    this.stopped = false;
    this.target?.addEventListener('online', this.onOnline);
    void this.store
      .getLastSyncedAt()
      .then((value) => {
        if (value) this.update({ lastSyncedAt: value });
      })
      .then(() => this.store.resetSending())
      .then(() => this.trigger())
      .catch(() => undefined);
  }

  stop(): void {
    this.started = false;
    this.stopped = true;
    this.target?.removeEventListener('online', this.onOnline);
    this.cancelTimer();
  }

  private readonly onOnline = () => {
    void this.trigger();
  };

  /** Sync now (single flight): a call during a running sync makes it look once more at the end. */
  trigger(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    this.cancelTimer();
    if (this.running) {
      this.rerun = true;
      return this.running;
    }
    const run = (async () => {
      do {
        this.rerun = false;
        try {
          await this.drain();
        } catch {
          // Storage or an unexpected answer: leave the queue as it is and try again later.
          this.update({ syncing: false });
          if (!this.stopped) this.scheduleRetry();
        }
      } while (this.rerun && !this.stopped);
    })().finally(() => {
      this.running = null;
    });
    this.running = run;
    return run;
  }

  private cancelTimer(): void {
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
  }

  private scheduleRetry(): void {
    this.failures += 1;
    this.update({ failing: true });
    const delay = Math.min(this.backoff.baseMs * 2 ** (this.failures - 1), this.backoff.maxMs);
    this.cancelTimer();
    this.timer = this.setTimer(
      () => {
        this.timer = null;
        void this.trigger();
      },
      Math.round(delay * (1 + this.jitter())),
    );
  }

  // ---- one pass over the queue ----------------------------------------------------------------

  private async drain(): Promise<void> {
    let limit = this.maxBatch;
    for (;;) {
      if (!this.isOnline() || !this.canSend()) return;
      const batch = await this.store.claimBatch(limit);
      if (batch.length === 0) {
        this.failures = 0;
        this.update({ failing: false });
        return;
      }
      this.update({ syncing: true });
      let response: DeliverySyncResponse;
      try {
        response = await this.send({
          deviceId: this.deviceId,
          actions: batch.map(toSyncAction),
        });
      } catch (error) {
        this.update({ syncing: false });
        if (isPermanentRefusal(error)) {
          // One malformed action must not block the queue: split the batch, and drop a single
          // action the server refuses outright.
          if (batch.length > 1) {
            await this.store.release(batch.map((action) => action.idempotencyKey));
            limit = Math.ceil(batch.length / 2);
            continue;
          }
          await this.dropRefused(batch[0], error);
          continue;
        }
        await this.store.release(batch.map((action) => action.idempotencyKey));
        this.scheduleRetry();
        return;
      }
      const retry = await this.apply(batch, response);
      this.update({ syncing: false });
      if (retry) {
        this.scheduleRetry();
        return;
      }
      this.failures = 0;
      this.update({ failing: false });
      limit = this.maxBatch;
    }
  }

  private async dropRefused(action: QueuedAction | undefined, error: unknown): Promise<void> {
    if (!action || !isApiError(error)) return;
    await this.store.addConflict({
      id: action.idempotencyKey,
      type: action.type,
      stopId: action.stopId,
      tripId: action.tripId,
      stopLabel: await this.stopLabel(action),
      occurredAt: action.occurredAt,
      problemCode: error.code,
      problemTitle: error.problem?.title ?? error.code,
      ...(error.problem?.detail ? { problemDetail: error.problem.detail } : {}),
      createdAt: this.now().toISOString(),
    });
    await this.store.removeActions([action.idempotencyKey]);
  }

  /** Apply the per-action results; `true` when something stays queued for a retry. */
  private async apply(batch: QueuedAction[], response: DeliverySyncResponse): Promise<boolean> {
    const byKey = new Map<string, DeliverySyncResult>();
    for (const result of response.results) {
      if (result.idempotencyKey) byKey.set(result.idempotencyKey, result);
    }
    const done: string[] = [];
    const retry: string[] = [];
    const refresh = new Set<string>();
    const syncedAt = this.now().toISOString();

    for (const action of batch) {
      const result = byKey.get(action.idempotencyKey);
      if (!result || result.outcome === 'RETRY') {
        retry.push(action.idempotencyKey);
        continue;
      }
      if (result.outcome === 'APPLIED' || result.outcome === 'DUPLICATE') {
        await this.store.addHistory({
          idempotencyKey: action.idempotencyKey,
          stopId: action.stopId,
          tripId: action.tripId,
          type: action.type,
          occurredAt: action.occurredAt,
          payload: action.payload,
          outcome: result.outcome,
          ...(result.returnNo ? { returnNo: result.returnNo } : {}),
          syncedAt,
        });
        if (result.delivery) {
          await this.mergeState(action, {
            status: result.delivery.status,
            version: result.delivery.version,
            ...(result.orderStatus ? { orderStatus: result.orderStatus } : {}),
            ...(result.invoice ? { invoice: result.invoice } : {}),
          });
        }
        if (action.type === 'CONFIRM') refresh.add(action.stopId);
      } else {
        // REJECTED: the server's state wins; tell the driver and fix the cache.
        const problem = result.problem;
        await this.store.addConflict({
          id: action.idempotencyKey,
          type: action.type,
          stopId: action.stopId,
          tripId: action.tripId,
          stopLabel: await this.stopLabel(action),
          occurredAt: action.occurredAt,
          problemCode: problem?.code ?? 'REJECTED',
          problemTitle: problem?.title ?? result.detail ?? 'REJECTED',
          ...((problem?.detail ?? result.detail)
            ? { problemDetail: problem?.detail ?? result.detail ?? '' }
            : {}),
          createdAt: syncedAt,
        });
        if (result.serverState) {
          await this.mergeState(action, {
            status: result.serverState.status,
            tripId: result.serverState.tripId,
            id: result.serverState.id,
          });
        }
        refresh.add(result.serverState?.id ?? action.stopId);
      }
      done.push(action.idempotencyKey);
    }

    await this.store.removeActions(done);
    if (retry.length > 0) await this.store.release(retry);
    if (done.length > 0) {
      await this.store.setLastSyncedAt(syncedAt);
      this.update({ lastSyncedAt: syncedAt });
    }
    await Promise.all([...refresh].map((id) => this.refreshOne(id)));
    return retry.length > 0;
  }

  private async mergeState(
    action: QueuedAction,
    patch: Partial<StopServerState> & Pick<StopServerState, 'status'>,
  ): Promise<void> {
    const id = patch.id ?? action.stopId;
    const previous = (await this.store.listStopStates()).find((state) => state.id === id);
    await this.store.putStopState({
      id,
      tripId: patch.tripId ?? previous?.tripId ?? action.tripId,
      ...(previous?.invoice ? { invoice: previous.invoice } : {}),
      ...(previous?.orderStatus ? { orderStatus: previous.orderStatus } : {}),
      ...(previous?.version !== undefined ? { version: previous.version } : {}),
      ...patch,
      updatedAt: this.now().toISOString(),
    });
  }

  /** Best effort: replace the cached delivery with the server's (corrected free lines, status). */
  private async refreshOne(id: string): Promise<void> {
    try {
      const delivery = await this.refreshDelivery(id);
      if (!delivery) return;
      await this.store.putDelivery(delivery);
      await this.store.putStopState({
        id: delivery.id,
        tripId: delivery.tripId,
        status: delivery.status,
        version: delivery.version,
        orderStatus: delivery.orderStatus,
        ...(delivery.invoice ? { invoice: delivery.invoice } : {}),
        updatedAt: this.now().toISOString(),
      });
    } catch {
      // Offline again or no access: the next successful load of the trip refreshes it.
    }
  }

  private async stopLabel(action: QueuedAction): Promise<string> {
    const trip = await this.store.getTrip(action.tripId);
    const stop = trip?.data.deliveries.find((candidate) => candidate.id === action.stopId);
    return stop ? `${stop.retailer.name} · ${stop.orderNo}` : STOP_LABEL_FALLBACK;
  }
}
