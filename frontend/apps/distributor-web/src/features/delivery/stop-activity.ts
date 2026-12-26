import type { DeliveryLine } from '@distributor/api-client';
import type { StopView } from './stop-model';
import type { CollectPayload, ConfirmPayload, QueuedAction, ReturnPayload } from './offline/types';

/** An action of this stop: waiting in the queue, or already accepted by the server. */
export interface Activity<P> {
  key: string;
  occurredAt: string;
  payload: P;
  waiting: boolean;
  returnNo?: string;
}

type PayloadOf<T extends QueuedAction['type']> = Extract<QueuedAction, { type: T }>['payload'];

const activities = <T extends 'CONFIRM' | 'RETURN' | 'COLLECT'>(
  stop: StopView,
  type: T,
): Activity<PayloadOf<T>>[] => {
  const result: Activity<PayloadOf<T>>[] = [];
  for (const entry of stop.history) {
    if (entry.type === type) {
      result.push({
        key: entry.idempotencyKey,
        occurredAt: entry.occurredAt,
        payload: entry.payload as PayloadOf<T>,
        waiting: false,
        ...(entry.returnNo ? { returnNo: entry.returnNo } : {}),
      });
    }
  }
  for (const action of stop.queued) {
    if (action.type === type) {
      result.push({
        key: action.idempotencyKey,
        occurredAt: action.occurredAt,
        payload: action.payload as PayloadOf<T>,
        waiting: true,
      });
    }
  }
  return result.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
};

export const confirmationOf = (stop: StopView): Activity<ConfirmPayload> | undefined =>
  activities(stop, 'CONFIRM')[0];
export const returnsOf = (stop: StopView): Activity<ReturnPayload>[] => activities(stop, 'RETURN');
export const collectionsOf = (stop: StopView): Activity<CollectPayload>[] =>
  activities(stop, 'COLLECT');

/** What the driver entered against what the server settled on, when they differ (free goods). */
export interface Adjustment {
  orderLineId: string;
  name: string;
  unit: string;
  entered: number;
  recorded: number;
}

export const adjustments = (stop: StopView): Adjustment[] => {
  const confirmation = confirmationOf(stop);
  if (!confirmation || !stop.delivery) return [];
  const result: Adjustment[] = [];
  for (const line of stop.delivery.lines) {
    const entered = confirmation.payload.lines.find(
      (candidate) => candidate.orderLineId === line.orderLineId,
    );
    if (entered && line.deliveredBase !== null && line.deliveredBase !== entered.deliveredBase) {
      result.push({
        orderLineId: line.orderLineId,
        name: line.productName,
        unit: line.baseUnit,
        entered: entered.deliveredBase,
        recorded: line.deliveredBase,
      });
    }
  }
  return result;
};

/** How much of each line the retailer got, for the return form (server numbers when known). */
export const deliveredByLine = (stop: StopView): Map<string, number> => {
  const result = new Map<string, number>();
  const server: readonly DeliveryLine[] = stop.delivery?.lines ?? [];
  if (server.some((line) => line.deliveredBase !== null)) {
    for (const line of server) result.set(line.orderLineId, line.deliveredBase ?? 0);
    return result;
  }
  const confirmation = confirmationOf(stop);
  for (const line of confirmation?.payload.lines ?? []) {
    const free = stop.stop.lines.find(
      (candidate) => candidate.orderLineId === line.orderLineId,
    )?.isFree;
    // Free goods are recalculated by the server: unknown until it answered.
    result.set(line.orderLineId, free ? 0 : line.deliveredBase);
  }
  return result;
};

export const returnedByLine = (stop: StopView): Map<string, number> => {
  const result = new Map<string, number>();
  for (const record of returnsOf(stop)) {
    for (const line of record.payload.lines) {
      result.set(line.orderLineId, (result.get(line.orderLineId) ?? 0) + line.quantityBase);
    }
  }
  return result;
};
