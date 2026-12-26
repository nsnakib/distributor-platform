import type {
  Delivery,
  DeliveryInvoice,
  DeliveryStatus,
  OrderStatus,
  Trip,
  TripDelivery,
} from '@distributor/api-client';
import { optimisticStatus } from './confirm-logic';
import type {
  CachedDelivery,
  CachedTrip,
  ConflictNotice,
  HistoryEntry,
  QueuedAction,
  StopServerState,
} from './offline/types';

/** Everything the screens read from the phone's storage, in one consistent snapshot. */
export interface DeliverySnapshot {
  trips: CachedTrip[];
  deliveries: CachedDelivery[];
  stopStates: StopServerState[];
  history: HistoryEntry[];
  actions: QueuedAction[];
  conflicts: ConflictNotice[];
}

export const EMPTY_SNAPSHOT: DeliverySnapshot = {
  trips: [],
  deliveries: [],
  stopStates: [],
  history: [],
  actions: [],
  conflicts: [],
};

export interface StopView {
  id: string;
  tripId: string;
  tripNo: string;
  stop: TripDelivery;
  /** What to show: the driver's own queued action first, then the server's word, then the cache. */
  status: DeliveryStatus;
  /** Queued actions of this stop (the screen says "Waiting to sync"). */
  queued: QueuedAction[];
  history: HistoryEntry[];
  invoice: DeliveryInvoice | null;
  orderStatus: OrderStatus | null;
  /** The server's delivery with the lines it settled on, when it was loaded. */
  delivery: Delivery | null;
}

export interface TripView {
  trip: Trip;
  cachedAt: string;
  stops: StopView[];
  /** Stops with no final status yet (a queued confirm or fail counts as final for the screen). */
  pending: number;
  queued: number;
}

const bySequence = (a: QueuedAction, b: QueuedAction) => a.sequence - b.sequence;

const statusOf = (
  stop: TripDelivery,
  state: StopServerState | undefined,
  cachedAt: string,
  queued: readonly QueuedAction[],
): DeliveryStatus => {
  const known = state && state.updatedAt >= cachedAt ? state.status : stop.status;
  if (known !== 'PENDING') return known;
  // The first action the driver took wins, as it does on the server (by occurredAt).
  const first = queued
    .filter((action) => action.type === 'CONFIRM' || action.type === 'FAIL')
    .sort(bySequence)[0];
  if (first?.type === 'CONFIRM') return optimisticStatus(first.payload, stop.lines);
  if (first?.type === 'FAIL') return 'FAILED';
  return 'PENDING';
};

export const buildTrips = (snapshot: DeliverySnapshot): TripView[] =>
  snapshot.trips
    .map((cached): TripView => {
      const stops = [...cached.data.deliveries]
        .sort((a, b) => a.stopSequence - b.stopSequence)
        .map((stop): StopView => {
          const state = snapshot.stopStates.find((candidate) => candidate.id === stop.id);
          const queued = snapshot.actions
            .filter((action) => action.stopId === stop.id)
            .sort(bySequence);
          const delivery = snapshot.deliveries.find((candidate) => candidate.id === stop.id);
          return {
            id: stop.id,
            tripId: cached.id,
            tripNo: cached.data.tripNo,
            stop,
            status: statusOf(stop, state, cached.cachedAt, queued),
            queued,
            history: snapshot.history
              .filter((entry) => entry.stopId === stop.id)
              .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt)),
            invoice: state?.invoice ?? delivery?.data.invoice ?? null,
            orderStatus: state?.orderStatus ?? delivery?.data.orderStatus ?? null,
            delivery: delivery?.data ?? null,
          };
        });
      return {
        trip: cached.data,
        cachedAt: cached.cachedAt,
        stops,
        pending: stops.filter((stop) => stop.status === 'PENDING').length,
        queued: snapshot.actions.filter((action) => action.tripId === cached.id).length,
      };
    })
    .sort((a, b) => a.trip.tripDate.localeCompare(b.trip.tripDate));

export const findStop = (trips: readonly TripView[], stopId: string): StopView | undefined =>
  trips.flatMap((trip) => trip.stops).find((stop) => stop.id === stopId);

/** Why "Back at warehouse" is not available yet, in priority order; `null` when it is. */
export type ReturnBlock =
  | { kind: 'offline' }
  | { kind: 'queued'; count: number }
  | { kind: 'pending'; count: number }
  | null;

export const returnBlock = (trip: TripView, online: boolean): ReturnBlock => {
  if (trip.queued > 0) return { kind: 'queued', count: trip.queued };
  if (trip.pending > 0) return { kind: 'pending', count: trip.pending };
  if (!online) return { kind: 'offline' };
  return null;
};

/** A stop with a final answer (delivered, partly, or failed): returns and payments follow. */
export const isResolved = (status: DeliveryStatus): boolean => status !== 'PENDING';
