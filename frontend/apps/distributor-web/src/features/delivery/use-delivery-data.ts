import { getDeliveryTrip, listDeliveryTrips, type ApiError } from '@distributor/api-client';
import { useSession } from '@distributor/api-client/react';
import { tenantQueryKey } from '@distributor/api-client';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useOnline } from '../../lib/use-online';
import { getDeliveryRuntime } from './offline/runtime';
import type { DeliveryStore } from './offline/types';
import { buildTrips, EMPTY_SNAPSHOT, type DeliverySnapshot, type TripView } from './stop-model';

export const readSnapshot = async (store: DeliveryStore): Promise<DeliverySnapshot> => {
  const [trips, deliveries, stopStates, history, actions, conflicts] = await Promise.all([
    store.listTrips(),
    store.listDeliveries(),
    store.listStopStates(),
    store.listHistory(),
    store.listActions(),
    store.listConflicts(),
  ]);
  return { trips, deliveries, stopStates, history, actions, conflicts };
};

/** The phone's storage as a snapshot that follows every write; `ready` once it was read. */
export const useDeliverySnapshot = (): { snapshot: DeliverySnapshot; ready: boolean } => {
  const { store } = getDeliveryRuntime();
  const [state, setState] = useState<{ snapshot: DeliverySnapshot; ready: boolean }>({
    snapshot: EMPTY_SNAPSHOT,
    ready: false,
  });
  useEffect(() => {
    let cancelled = false;
    let latest = 0;
    const load = () => {
      const run = ++latest;
      void readSnapshot(store)
        .then((snapshot) => {
          // Only the newest read counts: an older one may finish later and show stale data.
          if (!cancelled && run === latest) setState({ snapshot, ready: true });
        })
        .catch(() => {
          // Storage is not available (private mode, closed): show an empty phone, not a spinner.
          if (!cancelled && run === latest) setState({ snapshot: EMPTY_SNAPSHOT, ready: true });
        });
    };
    load();
    const unsubscribe = store.subscribe(load);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [store]);
  return state;
};

export const useTrips = (): { trips: TripView[]; snapshot: DeliverySnapshot; ready: boolean } => {
  const { snapshot, ready } = useDeliverySnapshot();
  const trips = useMemo(() => buildTrips(snapshot), [snapshot]);
  return { trips, snapshot, ready };
};

/** Load the driver's dispatched trips with their stops and keep them on the phone. */
export const refreshTrips = async (store: DeliveryStore): Promise<number> => {
  const list = await listDeliveryTrips({ driverId: 'me', status: 'DISPATCHED' });
  const trips = await Promise.all(
    list.data.items.map(async (item) => (await getDeliveryTrip(item.id)).data),
  );
  await store.putTrips(trips);
  await store.pruneTrips(trips.map((trip) => trip.id));
  return trips.length;
};

/** The online half of "My trip": fetch when signed in and online, results land in the store. */
export const useTripRefresh = () => {
  const { status } = useSession();
  const online = useOnline();
  const { store } = getDeliveryRuntime();
  return useQuery<number, ApiError>({
    queryKey: tenantQueryKey(['delivery', 'my-trips']),
    queryFn: () => refreshTrips(store),
    enabled: status === 'authenticated' && online,
    staleTime: 30_000,
  });
};
