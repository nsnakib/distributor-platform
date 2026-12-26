import 'fake-indexeddb/auto';
import { authSession } from '@distributor/api-client';
import { api, meFixture, problem } from '@distributor/api-client/testing';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import {
  applied,
  dispatchedTrip,
  invoice,
  rejected,
  serverDelivery,
  stop,
  syncResponse,
} from '../../../test/delivery-fixtures';
import { signInWith } from '../../../test/fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';
import { createDexieStore } from './offline/dexie-store';
import {
  createDeliveryRuntime,
  installDeliveryRuntime,
  resetDeliveryRuntime,
  getDeliveryRuntime,
} from './offline/runtime';
import { deleteTestDatabase } from './offline/test-helpers';
import type { DeliverySyncRequest, Trip } from '@distributor/api-client';

const DRIVER = ['deliveries.perform', 'trips.read', 'payments.collect', 'returns.request'];
let dbName = '';
let counter = 0;

beforeEach(() => {
  counter += 1;
  dbName = `delivery-ui-${counter}-${Math.random().toString(36).slice(2)}`;
  installDeliveryRuntime(createDeliveryRuntime({ store: createDexieStore(dbName) }));
  authSession.reset();
  onLine = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(true);
});
afterEach(async () => {
  cleanup();
  // TanStack's online manager only hears events while a query is mounted: reset it directly.
  onlineManager.setOnline(true);
  resetDeliveryRuntime();
  await deleteTestDatabase(dbName);
});

let onLine: MockInstance<() => boolean>;
const setNetwork = (up: boolean) => {
  onLine.mockReturnValue(up);
  window.dispatchEvent(new Event(up ? 'online' : 'offline'));
};
const goOffline = () => setNetwork(false);
const goOnline = () => setNetwork(true);

const serveTrip = (trip: Trip = dispatchedTrip()) => {
  server.use(
    http.get(api('/delivery-trips'), () =>
      HttpResponse.json({ items: [{ ...trip, deliveries: undefined }], nextCursor: null }),
    ),
    http.get(api('/delivery-trips/trip-1'), () => HttpResponse.json(trip)),
  );
};

describe('My trip (FE-6.01)', () => {
  it('lists the stops in order with status, address, a call link and progress', async () => {
    signInWith(DRIVER);
    serveTrip(
      dispatchedTrip({
        deliveries: [stop({ status: 'DELIVERED' }), dispatchedTrip().deliveries[1]!],
      }),
    );
    await renderRoute('/delivery');

    expect(await screen.findByRole('heading', { name: 'My trip' })).toBeInTheDocument();
    expect(await screen.findByText('1 of 2 stops done')).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Stops' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Rahman General Store');
    expect(rows[0]).toHaveTextContent('12 Main Road, Dhaka');
    expect(rows[0]).toHaveTextContent('Delivered');
    expect(rows[1]).toHaveTextContent('Cash Mart');
    expect(rows[1]).toHaveTextContent('Pending');
    expect(screen.getByRole('link', { name: 'Call Rahman General Store' })).toHaveAttribute(
      'href',
      'tel:+8801711000000',
    );
    expect(screen.queryByRole('link', { name: 'Call Cash Mart' })).not.toBeInTheDocument();
    // Kept on the phone for offline use.
    await waitFor(async () => expect(await getDeliveryRuntime().store.listTrips()).toHaveLength(1));
  });

  it('opens the saved trip with no network', async () => {
    signInWith(DRIVER);
    await getDeliveryRuntime().store.putTrips([dispatchedTrip()]);
    goOffline();
    await renderRoute('/delivery');

    expect(await screen.findByText('Rahman General Store')).toBeInTheDocument();
    expect(screen.getByText('Cash Mart')).toBeInTheDocument();
    expect(screen.getByText('Offline')).toBeInTheDocument();
    expect(screen.getByText(/Showing your trip as saved at/)).toBeInTheDocument();
  });

  it('says so when there is no saved trip and no network', async () => {
    signInWith(DRIVER);
    goOffline();
    await renderRoute('/delivery');
    expect(await screen.findByText('No saved trip on this phone')).toBeInTheDocument();
  });

  it('is refused without deliveries.perform', async () => {
    signInWith(['trips.read']);
    await renderRoute('/delivery');
    expect(await screen.findByText("You don't have access to this page")).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'My trip' })).not.toBeInTheDocument();
  });

  it('shows the nav entry only with the permission', async () => {
    signInWith(DRIVER);
    await renderRoute('/account');
    expect(await screen.findByRole('link', { name: 'My deliveries' })).toHaveAttribute(
      'href',
      '/delivery',
    );
  });

  it('opens from storage when the app starts without network after an earlier sign-in', async () => {
    // Session restore fails offline: anonymous. The phone remembers who signed in.
    await authSession.restore();
    expect(authSession.getSnapshot().status).toBe('anonymous');
    const { store } = getDeliveryRuntime();
    await store.setProfile({
      userId: 'u-1',
      me: meFixture({ permissions: DRIVER }),
      savedAt: '2026-12-16T03:00:00Z',
    });
    await store.putTrips([dispatchedTrip()]);
    goOffline();

    await renderRoute('/delivery');

    expect(await screen.findByText('Rahman General Store')).toBeInTheDocument();
    expect(screen.getByText('Offline')).toBeInTheDocument();
  });

  it('goes to sign-in when offline and nobody signed in on this phone before', async () => {
    await authSession.restore();
    goOffline();
    const { router } = await renderRoute('/delivery');
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
  });
});

describe('Stop screen: everything is queued locally (FE-6.02)', () => {
  const colaName = 'Cola 250 ml';

  it('shows free lines read-only with the note that the server recalculates them', async () => {
    signInWith(DRIVER);
    await getDeliveryRuntime().store.putTrips([dispatchedTrip()]);
    goOffline();
    await renderRoute('/delivery/stops/del-1');

    expect(
      await screen.findByRole('heading', { name: 'Rahman General Store' }),
    ).toBeInTheDocument();
    const free = screen.getByRole('region', { name: 'Free goods' });
    expect(free).toHaveTextContent('Cola 250 ml');
    expect(free).toHaveTextContent('4 PCS');
    expect(within(free).queryByRole('textbox')).not.toBeInTheDocument();
    expect(free).toHaveTextContent('The system recalculates free goods after shortages.');
    // Only the paid line has steppers.
    expect(screen.getAllByRole('textbox', { name: /^Delivered, / })).toHaveLength(1);
  });

  it('checks live that delivered, short and refused add up, and blocks the confirm until they do', async () => {
    signInWith(DRIVER);
    await getDeliveryRuntime().store.putTrips([dispatchedTrip()]);
    goOffline();
    await renderRoute('/delivery/stops/del-1');
    const delivered = await screen.findByRole('textbox', { name: `Delivered, ${colaName}` });
    const confirm = screen.getByRole('button', { name: 'Confirm delivery' });
    expect(screen.getByText('Adds up: 48 of 48.')).toBeInTheDocument();
    expect(confirm).toBeEnabled();

    await userEvent.clear(delivered);
    await userEvent.type(delivered, '40');
    expect(screen.getByText('Adds up to 40 of 48. 8 more to account for.')).toBeInTheDocument();
    expect(confirm).toBeDisabled();
    expect(screen.getByText('Fix 1 line to confirm.')).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: `Increase: Refused by the retailer, ${colaName}` }),
    );
    // Refused takes its part from delivered, so one tap balances the line again.
    expect(delivered).toHaveValue('47');
    expect(screen.getByText('Adds up: 48 of 48.')).toBeInTheDocument();
    expect(confirm).toBeEnabled();
  });

  it('queues a partial confirmation while offline and shows "Waiting to sync"', async () => {
    signInWith(DRIVER);
    const { store } = getDeliveryRuntime();
    await store.putTrips([dispatchedTrip()]);
    const sync = vi.fn();
    server.use(
      http.post(api('/deliveries/sync'), () => {
        sync();
        return HttpResponse.json(syncResponse([]));
      }),
    );
    goOffline();
    await renderRoute('/delivery/stops/del-1');
    await screen.findByRole('heading', { name: 'Rahman General Store' });

    await userEvent.click(
      screen.getByRole('button', {
        name: `Increase: Short (missing from the vehicle), ${colaName}`,
      }),
    );
    await userEvent.type(screen.getByLabelText('Received by (optional)'), 'Rahim');
    await userEvent.click(screen.getByRole('button', { name: 'Confirm delivery' }));

    expect(await screen.findAllByText('Waiting to sync')).not.toHaveLength(0);
    expect(screen.getByText('Partly delivered')).toBeInTheDocument();
    expect(screen.getByText('1 waiting')).toBeInTheDocument();
    expect(screen.getByText('Received by Rahim')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm delivery' })).not.toBeInTheDocument();
    const [action] = await store.listActions();
    expect(action).toMatchObject({
      type: 'CONFIRM',
      stopId: 'del-1',
      status: 'queued',
      payload: {
        receivedBy: 'Rahim',
        lines: [
          { orderLineId: 'line-1', deliveredBase: 47, shortBase: 1, refusedBase: 0 },
          { orderLineId: 'line-2', deliveredBase: 4, shortBase: 0, refusedBase: 0 },
        ],
      },
    });
    expect(sync).not.toHaveBeenCalled();
  });

  it('sends the queue when the network returns, shows the invoice and what the server changed', async () => {
    signInWith(DRIVER);
    const { store } = getDeliveryRuntime();
    await store.putTrips([dispatchedTrip()]);
    const requests: DeliverySyncRequest[] = [];
    server.use(
      http.post(api('/deliveries/sync'), async ({ request }) => {
        const body = (await request.json()) as DeliverySyncRequest;
        requests.push(body);
        return HttpResponse.json(
          syncResponse(
            body.actions.map((action) =>
              applied(
                action.idempotencyKey,
                { id: 'del-1', status: 'PARTIALLY_DELIVERED' },
                { orderStatus: 'PARTIALLY_DELIVERED', invoice: invoice() },
              ),
            ),
          ),
        );
      }),
      http.get(api('/deliveries/del-1'), () => HttpResponse.json(serverDelivery())),
    );
    goOffline();
    await renderRoute('/delivery/stops/del-1');
    await screen.findByRole('heading', { name: 'Rahman General Store' });
    await userEvent.click(
      screen.getByRole('button', {
        name: `Increase: Short (missing from the vehicle), ${colaName}`,
      }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Confirm delivery' }));
    await screen.findAllByText('Waiting to sync');
    const queuedKey = (await store.listActions())[0]?.idempotencyKey;

    goOnline();

    expect(await screen.findByText(/INV-000501/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Waiting to sync')).not.toBeInTheDocument());
    expect(requests).toHaveLength(1);
    expect(requests[0]?.actions[0]?.idempotencyKey).toBe(queuedKey);
    expect(await store.listActions()).toEqual([]);
    // Free line: the driver sent 4, the server settled on 3 after the shortage.
    expect(
      await screen.findByText('Cola 250 ml: you entered 4 PCS, the system recorded 3 PCS.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Last synced/)).toBeInTheDocument();
  });

  it('opens a notice when the server refuses an action and keeps its own state', async () => {
    signInWith(DRIVER);
    const { store } = getDeliveryRuntime();
    await store.putTrips([dispatchedTrip()]);
    server.use(
      http.post(api('/deliveries/sync'), async ({ request }) => {
        const body = (await request.json()) as DeliverySyncRequest;
        return HttpResponse.json(
          syncResponse(
            body.actions.map((action) =>
              rejected(
                action.idempotencyKey,
                'DELIVERY_INVALID_TRANSITION',
                'Delivery already resolved',
                {
                  id: 'del-1',
                  status: 'DELIVERED',
                  tripId: 'trip-1',
                },
              ),
            ),
          ),
        );
      }),
      http.get(api('/deliveries/del-1'), () =>
        HttpResponse.json(serverDelivery({ status: 'DELIVERED', orderStatus: 'DELIVERED' })),
      ),
    );
    goOffline();
    await renderRoute('/delivery/stops/del-1');
    await screen.findByRole('heading', { name: 'Rahman General Store' });
    await userEvent.click(screen.getByRole('button', { name: 'Confirm delivery' }));
    await screen.findAllByText('Waiting to sync');

    goOnline();

    const badge = await screen.findByRole('button', { name: '1 conflict' });
    expect(screen.getByText('Delivered')).toBeInTheDocument();
    await userEvent.click(badge);
    const sheet = await screen.findByRole('dialog', { name: 'Not applied' });
    expect(
      within(sheet).getByText(/Delivery confirmation · Rahman General Store · SO-000123/),
    ).toBeInTheDocument();
    expect(
      within(sheet).getByText(
        'This delivery was already completed or changed. Refresh to see its current state.',
      ),
    ).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Dismiss' }));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: '1 conflict' })).not.toBeInTheDocument(),
    );
  });

  it('queues a failed stop with a reason', async () => {
    signInWith(DRIVER);
    const { store } = getDeliveryRuntime();
    await store.putTrips([dispatchedTrip()]);
    goOffline();
    await renderRoute('/delivery/stops/del-1');
    await userEvent.click(await screen.findByRole('button', { name: 'Could not deliver' }));
    const dialog = await screen.findByRole('dialog', { name: 'Could not deliver' });

    await userEvent.click(within(dialog).getByRole('button', { name: 'Mark as failed' }));
    expect(await within(dialog).findByText('Choose a reason.')).toBeInTheDocument();
    expect(await store.listActions()).toHaveLength(0);

    await userEvent.selectOptions(within(dialog).getByLabelText('Reason'), 'Shop closed');
    await userEvent.type(within(dialog).getByLabelText('Note (optional)'), 'Shutters down');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mark as failed' }));

    await waitFor(async () => expect(await store.listActions()).toHaveLength(1));
    expect((await store.listActions())[0]).toMatchObject({
      type: 'FAIL',
      payload: { reason: 'SHOP_CLOSED', note: 'Shutters down' },
    });
    expect(await screen.findByText('Failed')).toBeInTheDocument();
    expect(screen.getByText('Shop closed')).toBeInTheDocument();
  });

  const deliveredStop = async () => {
    const { store } = getDeliveryRuntime();
    await store.putTrips([dispatchedTrip()]);
    await store.putStopState({
      id: 'del-1',
      tripId: 'trip-1',
      status: 'PARTIALLY_DELIVERED',
      invoice: invoice(),
      updatedAt: new Date(Date.now() + 1000).toISOString(),
    });
    await store.putDelivery(serverDelivery());
    return store;
  };

  it('records goods the retailer returns, never more than was delivered', async () => {
    signInWith(DRIVER);
    const store = await deliveredStop();
    goOffline();
    await renderRoute('/delivery/stops/del-1');
    await userEvent.click(await screen.findByRole('button', { name: 'Retailer returns goods' }));
    const dialog = await screen.findByRole('dialog', { name: 'Retailer returns goods' });

    const quantity = within(dialog).getByRole('textbox', { name: 'Quantity returned' });
    await userEvent.clear(quantity);
    await userEvent.type(quantity, '40');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record return' }));
    expect(await within(dialog).findByText('At most 36 can be returned.')).toBeInTheDocument();

    await userEvent.clear(quantity);
    await userEvent.type(quantity, '2');
    await userEvent.selectOptions(within(dialog).getByLabelText('Condition'), 'Damaged');
    await userEvent.type(within(dialog).getByLabelText('Reason (optional)'), 'Leaking');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record return' }));

    await waitFor(async () => expect(await store.listActions()).toHaveLength(1));
    expect((await store.listActions())[0]).toMatchObject({
      type: 'RETURN',
      payload: {
        lines: [
          { orderLineId: 'line-1', quantityBase: 2, condition: 'DAMAGED', reason: 'Leaking' },
        ],
      },
    });
    expect(await screen.findByText(/Return: Cola 250 ml, 2 \(Damaged\)/)).toBeInTheDocument();
  });

  it('collects cash in minor units and needs a number for a cheque', async () => {
    signInWith(DRIVER);
    const store = await deliveredStop();
    goOffline();
    await renderRoute('/delivery/stops/del-1');
    await userEvent.click(await screen.findByRole('button', { name: 'Collect payment' }));
    const dialog = await screen.findByRole('dialog', { name: 'Collect payment' });

    await userEvent.type(within(dialog).getByLabelText('Amount'), '1250.50');
    await userEvent.selectOptions(within(dialog).getByLabelText('Method'), 'Cheque');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record payment' }));
    expect(await within(dialog).findByText('Enter the cheque number.')).toBeInTheDocument();
    expect(await store.listActions()).toHaveLength(0);

    await userEvent.type(within(dialog).getByLabelText('Cheque number'), 'CHQ-77');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record payment' }));

    await waitFor(async () => expect(await store.listActions()).toHaveLength(1));
    expect((await store.listActions())[0]).toMatchObject({
      type: 'COLLECT',
      stopId: 'del-1',
      payload: {
        retailerId: 'ret-1',
        amount: { amountMinor: 125050, currency: 'BDT' },
        method: 'CHEQUE',
        reference: 'CHQ-77',
      },
    });
  });

  it('hides payment collection without payments.collect', async () => {
    signInWith(['deliveries.perform', 'trips.read']);
    await deliveredStop();
    goOffline();
    await renderRoute('/delivery/stops/del-1');
    await screen.findByRole('button', { name: 'Retailer returns goods' });
    expect(screen.queryByRole('button', { name: 'Collect payment' })).not.toBeInTheDocument();
  });
});

describe('Back at warehouse', () => {
  const resolvedTrip = () =>
    dispatchedTrip({
      deliveries: [
        stop({ status: 'DELIVERED' }),
        { ...dispatchedTrip().deliveries[1]!, status: 'FAILED' },
      ],
    });

  it('is disabled and says why while a stop is pending or an action is queued', async () => {
    signInWith(DRIVER);
    const { store } = getDeliveryRuntime();
    serveTrip(dispatchedTrip());
    server.use(http.post(api('/deliveries/sync'), () => HttpResponse.json(syncResponse([]))));
    await renderRoute('/delivery');
    const button = await screen.findByRole('button', { name: 'Back at warehouse' });
    expect(button).toBeDisabled();
    expect(screen.getByText(/2 stops are not finished\./)).toBeInTheDocument();

    // Both stops answered on the phone, but nothing was sent yet.
    goOffline();
    await store.enqueue({
      type: 'CONFIRM',
      stopId: 'del-1',
      tripId: 'trip-1',
      payload: {
        lines: [{ orderLineId: 'line-1', deliveredBase: 48, shortBase: 0, refusedBase: 0 }],
      },
    });
    await store.enqueue({
      type: 'FAIL',
      stopId: 'del-2',
      tripId: 'trip-1',
      payload: { reason: 'OTHER' },
    });
    expect(await screen.findByText(/2 actions are still waiting to sync\./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back at warehouse' })).toBeDisabled();
  });

  it('is enabled once everything is resolved and sent, and marks the trip returned', async () => {
    signInWith(DRIVER);
    serveTrip(resolvedTrip());
    const keys: (string | null)[] = [];
    server.use(
      http.post(api('/delivery-trips/trip-1/mark-returned'), ({ request }) => {
        keys.push(request.headers.get('Idempotency-Key'));
        return HttpResponse.json({ ...dispatchedTrip(), status: 'RETURNED' });
      }),
    );
    await renderRoute('/delivery');
    const button = await screen.findByRole('button', { name: 'Back at warehouse' });
    await waitFor(() => expect(button).toBeEnabled());

    // The trip leaves the "dispatched" list once it is returned.
    server.use(
      http.get(api('/delivery-trips'), () => HttpResponse.json({ items: [], nextCursor: null })),
    );
    await userEvent.click(button);
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Back at warehouse' }));

    expect(await screen.findByText('Trip TR-000045 marked as returned')).toBeInTheDocument();
    expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/);
    await waitFor(() => expect(screen.queryByText('Rahman General Store')).not.toBeInTheDocument());
  });

  it('is disabled while offline even when everything is sent', async () => {
    signInWith(DRIVER);
    await getDeliveryRuntime().store.putTrips([resolvedTrip()]);
    goOffline();
    await renderRoute('/delivery');
    expect(await screen.findByRole('button', { name: 'Back at warehouse' })).toBeDisabled();
    expect(
      screen.getByText('You need a network connection to finish the trip.'),
    ).toBeInTheDocument();
  });

  it('names the stops the server says are unresolved (409 DELIVERIES_UNRESOLVED)', async () => {
    signInWith(DRIVER);
    serveTrip(resolvedTrip());
    server.use(
      http.post(api('/delivery-trips/trip-1/mark-returned'), () =>
        problem(409, 'DELIVERIES_UNRESOLVED', { data: { deliveryIds: ['del-2'] } }),
      ),
    );
    await renderRoute('/delivery');
    const button = await screen.findByRole('button', { name: 'Back at warehouse' });
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.click(button);
    await userEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Back at warehouse',
      }),
    );

    expect(
      await screen.findByText(
        'Some stops on this trip are still pending. Deliver or fail each stop first.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/Not finished: Cash Mart/)).toBeInTheDocument();
  });
});
