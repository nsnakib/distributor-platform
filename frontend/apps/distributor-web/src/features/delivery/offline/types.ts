import type {
  Delivery,
  DeliveryFailureReason,
  DeliveryInvoice,
  DeliveryStatus,
  Me,
  Money,
  OrderStatus,
  ReturnCondition,
  Trip,
} from '@distributor/api-client';

/** What the driver can do at a stop; the values are the `type` of a sync action (API 6.13). */
export type ActionType = 'CONFIRM' | 'FAIL' | 'RETURN' | 'COLLECT';

export interface ConfirmLineInput {
  orderLineId: string;
  deliveredBase: number;
  shortBase: number;
  refusedBase: number;
  reason?: string;
}

export interface ConfirmPayload {
  receivedBy?: string;
  lines: ConfirmLineInput[];
}

export interface FailPayload {
  reason: DeliveryFailureReason;
  note?: string;
}

export interface ReturnLineInput {
  orderLineId: string;
  quantityBase: number;
  condition: ReturnCondition;
  reason?: string;
}

export interface ReturnPayload {
  reason?: string;
  lines: ReturnLineInput[];
}

export interface CollectPayload {
  retailerId: string;
  amount: Money;
  method: 'CASH' | 'CHEQUE';
  reference?: string;
}

interface ActionBase {
  /** Created once when the driver taps and never regenerated: the server's replay protection. */
  idempotencyKey: string;
  /** Monotonic per device; the server applies actions by `occurredAt`, then `sequence`. */
  sequence: number;
  /** The time of the driver's tap (a collection's time for COLLECT). */
  occurredAt: string;
  /** Local only: the stop (delivery) the driver was on, also for COLLECT. */
  stopId: string;
  tripId: string;
  /** `sending` is reset to `queued` on start (a crash mid-request leaves it behind). */
  status: 'queued' | 'sending';
  attempts: number;
  createdAt: string;
}

export type QueuedAction = ActionBase &
  (
    | { type: 'CONFIRM'; payload: ConfirmPayload }
    | { type: 'FAIL'; payload: FailPayload }
    | { type: 'RETURN'; payload: ReturnPayload }
    | { type: 'COLLECT'; payload: CollectPayload }
  );

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** What a screen hands over; the queue adds the key, sequence and times. */
export type NewAction = DistributiveOmit<
  QueuedAction,
  'idempotencyKey' | 'sequence' | 'occurredAt' | 'status' | 'attempts' | 'createdAt'
>;

export interface CachedTrip {
  id: string;
  data: Trip;
  cachedAt: string;
}

export interface CachedDelivery {
  id: string;
  tripId: string;
  data: Delivery;
  cachedAt: string;
}

/** What the server told us about a stop through sync results (it wins over the cached trip). */
export interface StopServerState {
  id: string;
  tripId: string;
  status: DeliveryStatus;
  version?: number;
  orderStatus?: OrderStatus;
  invoice?: DeliveryInvoice;
  updatedAt: string;
}

/** An action the server accepted, kept so the stop screen can show what was recorded. */
export interface HistoryEntry {
  idempotencyKey: string;
  stopId: string;
  tripId: string;
  type: ActionType;
  occurredAt: string;
  payload: QueuedAction['payload'];
  outcome: 'APPLIED' | 'DUPLICATE';
  returnNo?: string;
  syncedAt: string;
}

/** An action the server refused for good; the driver is told why and the action is dropped. */
export interface ConflictNotice {
  /** The idempotency key of the dropped action. */
  id: string;
  type: ActionType;
  stopId: string;
  tripId: string;
  /** "Retailer · SO-000123", captured when the notice is created. */
  stopLabel: string;
  occurredAt: string;
  problemCode: string;
  problemTitle: string;
  problemDetail?: string;
  createdAt: string;
}

export interface DriverProfile {
  userId: string;
  me: Me;
  savedAt: string;
}

export interface SyncStatusSnapshot {
  /** A request is in flight. */
  syncing: boolean;
  lastSyncedAt: string | null;
  /** The last attempt failed (network, server error) and a retry is scheduled. */
  failing: boolean;
}

/**
 * Everything the delivery app keeps on the phone. A small interface so the Dexie implementation
 * can be swapped for another one in tests.
 */
export interface DeliveryStore {
  // trips and deliveries cached for offline use
  putTrips(trips: readonly Trip[]): Promise<void>;
  listTrips(): Promise<CachedTrip[]>;
  getTrip(id: string): Promise<CachedTrip | undefined>;
  putDelivery(delivery: Delivery): Promise<void>;
  getDelivery(id: string): Promise<CachedDelivery | undefined>;
  listDeliveries(): Promise<CachedDelivery[]>;
  // what the server said about stops
  putStopState(state: StopServerState): Promise<void>;
  listStopStates(): Promise<StopServerState[]>;
  addHistory(entry: HistoryEntry): Promise<void>;
  listHistory(): Promise<HistoryEntry[]>;
  // the action queue
  enqueue(action: NewAction, now?: Date): Promise<QueuedAction>;
  listActions(): Promise<QueuedAction[]>;
  /** Mark the first `limit` queued actions (by sequence) as sending and return them. */
  claimBatch(limit: number): Promise<QueuedAction[]>;
  /** Put sent actions back to `queued`, counting the attempt. */
  release(keys: readonly string[]): Promise<void>;
  removeActions(keys: readonly string[]): Promise<void>;
  resetSending(): Promise<void>;
  // conflicts
  addConflict(notice: ConflictNotice): Promise<void>;
  listConflicts(): Promise<ConflictNotice[]>;
  dismissConflict(id: string): Promise<void>;
  // small values
  getProfile(): Promise<DriverProfile | undefined>;
  setProfile(profile: DriverProfile | null): Promise<void>;
  getLastSyncedAt(): Promise<string | null>;
  setLastSyncedAt(value: string): Promise<void>;
  /** Drop cached trips (and their deliveries and states) that are not in `keep` and have no queued action. */
  pruneTrips(keep: readonly string[]): Promise<void>;
  /** Called after every write; returns the unsubscribe function. */
  subscribe(listener: () => void): () => void;
  close(): void;
}
