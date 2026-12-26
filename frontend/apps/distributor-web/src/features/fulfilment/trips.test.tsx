import type { Trip } from '@distributor/api-client';
import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lookups, page, signInWith } from '../../../test/fixtures';
import { staffUser, trip, tripDelivery, tripSummary } from '../../../test/fulfilment-fixtures';
import { orderSummary } from '../../../test/order-fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';
import { productHandlers } from '../../../test/stock-fixtures';

const READ = ['trips.read', 'routes.read'];
const MANAGER = [
  ...READ,
  'trips.manage',
  'orders.read',
  'users.read',
  'warehouses.read',
  'catalogue.read',
];

const staff = () =>
  http.get(api('/users'), () =>
    HttpResponse.json(
      page([staffUser('driver-1', 'Karim Hossain'), staffUser('driver-2', 'Salma Akter')]),
    ),
  );

const packedOrders = (requests: URL[] = []) =>
  http.get(api('/orders'), ({ request }) => {
    const url = new URL(request.url);
    requests.push(url);
    return HttpResponse.json(
      page([
        orderSummary({ id: 'ord-1', orderNo: 'SO-000123', status: 'PACKED' }),
        orderSummary({
          id: 'ord-2',
          orderNo: 'SO-000124',
          status: 'PACKED',
          retailer: { id: 'ret-2', code: 'RT-0002', name: 'Cash Mart' },
        }),
        orderSummary({
          id: 'ord-3',
          orderNo: 'SO-000125',
          status: 'PACKED',
          retailer: { id: 'ret-3', code: 'RT-0003', name: 'Dhaka Mart' },
        }),
      ]),
    );
  });

describe('Trips list (FE-5.03)', () => {
  beforeEach(() => authSession.reset());

  it('lists trips and sends the status, date range, route and driver filters', async () => {
    signInWith([...READ, 'users.read']);
    const requests: URL[] = [];
    server.use(
      ...lookups(),
      staff(),
      http.get(api('/delivery-trips'), ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json(
          page([
            tripSummary(),
            tripSummary({ id: 'trip-2', tripNo: 'TR-000046', status: 'DISPATCHED' }),
          ]),
        );
      }),
    );
    await renderRoute('/trips');

    const table = await screen.findByRole('table', { name: 'Delivery trips' });
    expect(await within(table).findByRole('link', { name: 'TR-000045' })).toHaveAttribute(
      'href',
      '/trips/trip-1',
    );
    expect(within(table).getAllByText('Karim Hossain')).toHaveLength(2);
    expect(within(table).getByText('Planned')).toBeInTheDocument();
    expect(within(table).getByText('On the road')).toBeInTheDocument();
    // Without trips.manage there is no way to plan a trip.
    expect(screen.queryByRole('link', { name: 'Plan a trip' })).not.toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Status'), 'Planned');
    fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2026-12-15' } });
    fireEvent.change(screen.getByLabelText('To date'), { target: { value: '2026-12-20' } });
    await userEvent.selectOptions(await screen.findByLabelText('Route'), 'Mirpur');
    await userEvent.selectOptions(screen.getByLabelText('Driver'), 'Me');

    await waitFor(() => expect(requests.at(-1)?.searchParams.get('driverId')).toBe('me'));
    const last = requests.at(-1);
    expect(last?.searchParams.get('status')).toBe('PLANNED');
    expect(last?.searchParams.get('tripDateFrom')).toBe('2026-12-15');
    expect(last?.searchParams.get('tripDateTo')).toBe('2026-12-20');
    expect(last?.searchParams.get('routeId')).toBe('route-1');
  });

  it('loads the next page with the cursor and offers planning to managers', async () => {
    signInWith(MANAGER);
    const requests: URL[] = [];
    server.use(
      ...lookups(),
      staff(),
      http.get(api('/delivery-trips'), ({ request }) => {
        const url = new URL(request.url);
        requests.push(url);
        return url.searchParams.get('cursor') === 'c2'
          ? HttpResponse.json(page([tripSummary({ id: 'trip-9', tripNo: 'TR-000099' })]))
          : HttpResponse.json(page([tripSummary()], 'c2'));
      }),
    );
    await renderRoute('/trips');

    const table = await screen.findByRole('table', { name: 'Delivery trips' });
    await within(table).findByText('TR-000045');
    expect(screen.getByRole('link', { name: 'Plan a trip' })).toHaveAttribute('href', '/trips/new');
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await within(table).findByText('TR-000099')).toBeInTheDocument();
    expect(requests.at(-1)?.searchParams.get('cursor')).toBe('c2');
  });

  it('says so when there are no trips', async () => {
    signInWith(READ);
    server.use(
      ...lookups(),
      http.get(api('/users'), () => HttpResponse.json(page([]))),
      http.get(api('/delivery-trips'), () => HttpResponse.json(page([]))),
    );
    await renderRoute('/trips');
    expect(await screen.findByText('No trips yet')).toBeInTheDocument();
  });

  it('needs trips.read, and trips.manage to plan', async () => {
    signInWith(['picking.perform']);
    await renderRoute('/trips');
    expect(await screen.findByText("You don't have access to this page")).toBeInTheDocument();
  });
});

describe('Trip planning (FE-5.03)', () => {
  beforeEach(() => authSession.reset());

  const fill = async () => {
    await screen.findByRole('option', { name: 'Mirpur' });
    await screen.findByRole('option', { name: 'Karim Hossain' });
    await userEvent.selectOptions(screen.getByLabelText('Route'), 'Mirpur');
    await userEvent.selectOptions(screen.getByLabelText('Driver'), 'Karim Hossain');
    fireEvent.change(screen.getByLabelText('Trip date'), { target: { value: '2026-12-16' } });
    await userEvent.type(screen.getByLabelText('Vehicle note'), 'Pickup DHK-11-2233');
  };

  it('needs a route, a driver and at least one order', async () => {
    signInWith(MANAGER);
    server.use(...lookups(), staff(), packedOrders());
    await renderRoute('/trips/new');

    await userEvent.click(await screen.findByRole('button', { name: 'Plan trip' }));
    expect(screen.getAllByText('This field is required.')).toHaveLength(2);
    expect(screen.getByText('Choose at least one order.')).toBeInTheDocument();
    expect(screen.getByText('Choose a route to see its packed orders.')).toBeInTheDocument();
  });

  it('plans a trip from the PACKED orders of the route and retries with the same Idempotency-Key', async () => {
    signInWith(MANAGER);
    const orderRequests: URL[] = [];
    const calls: { key: string | null; body: unknown }[] = [];
    server.use(
      ...lookups(),
      staff(),
      packedOrders(orderRequests),
      http.post(api('/delivery-trips'), async ({ request }) => {
        calls.push({ key: request.headers.get('Idempotency-Key'), body: await request.json() });
        return calls.length === 1
          ? HttpResponse.error()
          : HttpResponse.json(trip({ version: 1 }), { status: 201 });
      }),
      http.get(api('/delivery-trips/trip-1'), () => HttpResponse.json(trip())),
      ...productHandlers(),
    );
    const { router } = await renderRoute('/trips/new');
    await fill();

    const list = await screen.findByRole('list', { name: 'Packed orders' });
    expect(orderRequests.at(-1)?.searchParams.get('status')).toBe('PACKED');
    expect(orderRequests.at(-1)?.searchParams.get('routeId')).toBe('route-1');
    await userEvent.click(within(list).getByRole('checkbox', { name: /SO-000123/ }));
    await userEvent.click(within(list).getByRole('checkbox', { name: /SO-000125/ }));
    expect(screen.getByText('2 orders selected')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Plan trip' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/trips/new');

    await userEvent.click(screen.getByRole('button', { name: 'Plan trip' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/trips/trip-1'));

    expect(calls).toHaveLength(2);
    expect(calls[0]?.key).toMatch(/^[0-9a-f-]{36}$/);
    // The first attempt may have reached the server, so the retry carries the same key.
    expect(calls[1]?.key).toBe(calls[0]?.key);
    expect(calls[1]?.body).toEqual({
      routeId: 'route-1',
      driverId: 'driver-1',
      tripDate: '2026-12-16',
      vehicleNote: 'Pickup DHK-11-2233',
      orderIds: ['ord-1', 'ord-3'],
    });
    expect(
      await screen.findByRole('heading', { name: 'Rahman General Store' }),
    ).toBeInTheDocument();
  });

  it('lists the orders of TRIP_ORDER_NOT_PACKED by number and removes them from the selection', async () => {
    signInWith(MANAGER);
    const calls: { key: string | null; body: { orderIds: string[] } }[] = [];
    server.use(
      ...lookups(),
      staff(),
      packedOrders(),
      http.post(api('/delivery-trips'), async ({ request }) => {
        const body = (await request.json()) as { orderIds: string[] };
        calls.push({ key: request.headers.get('Idempotency-Key'), body });
        return body.orderIds.includes('ord-2')
          ? problem(409, 'TRIP_ORDER_NOT_PACKED', { data: { orderIds: ['ord-2'] } })
          : HttpResponse.json(trip(), { status: 201 });
      }),
      http.get(api('/delivery-trips/trip-1'), () => HttpResponse.json(trip())),
      ...productHandlers(),
    );
    const { router } = await renderRoute('/trips/new');
    await fill();
    const list = await screen.findByRole('list', { name: 'Packed orders' });
    await userEvent.click(within(list).getByRole('checkbox', { name: /SO-000123/ }));
    await userEvent.click(within(list).getByRole('checkbox', { name: /SO-000124/ }));

    await userEvent.click(screen.getByRole('button', { name: 'Plan trip' }));

    const alert = await screen.findByText('Some orders are no longer packed');
    const panel = alert.closest<HTMLElement>('[role="alert"]')!;
    expect(within(panel).getByText('SO-000124')).toBeInTheDocument();
    expect(within(panel).queryByText('SO-000123')).not.toBeInTheDocument();
    await userEvent.click(
      within(panel).getByRole('button', { name: 'Remove this order from the trip' }),
    );
    expect(screen.queryByText('Some orders are no longer packed')).not.toBeInTheDocument();
    expect(screen.getByText('1 order selected')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Plan trip' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/trips/trip-1'));
    expect(calls[1]?.body.orderIds).toEqual(['ord-1']);
    // A refusal is a definite answer, so the corrected request is a new request.
    expect(calls[1]?.key).not.toBe(calls[0]?.key);
  });

  it.each([
    ['TRIP_ORDER_ROUTE_MISMATCH', 'Some orders belong to another route'],
    ['TRIP_ORDER_WAREHOUSE_MISMATCH', 'Some orders were packed in another warehouse'],
    ['TRIP_ORDER_ALREADY_PLANNED', 'Some orders are already on another trip'],
  ])('explains %s', async (code, title) => {
    signInWith(MANAGER);
    server.use(
      ...lookups(),
      staff(),
      packedOrders(),
      http.post(api('/delivery-trips'), () =>
        problem(code === 'TRIP_ORDER_ALREADY_PLANNED' ? 409 : 422, code, {
          data: { orderIds: ['ord-3'] },
        }),
      ),
    );
    await renderRoute('/trips/new');
    await fill();
    const list = await screen.findByRole('list', { name: 'Packed orders' });
    await userEvent.click(within(list).getByRole('checkbox', { name: /SO-000125/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Plan trip' }));

    const panel = (await screen.findByText(title)).closest<HTMLElement>('[role="alert"]')!;
    expect(within(panel).getByText('SO-000125')).toBeInTheDocument();
  });
});

describe('Trip detail and dispatch (FE-5.03)', () => {
  beforeEach(() => authSession.reset());

  /** A trip the handlers serve; tests change `current.trip`. */
  const serve = (initial: Trip = trip()) => {
    const current = { trip: initial };
    server.use(
      ...lookups(),
      staff(),
      packedOrders(),
      ...productHandlers(),
      http.get(api('/delivery-trips/trip-1'), () => HttpResponse.json(current.trip)),
    );
    return current;
  };

  it('shows the stops in stop order', async () => {
    signInWith([...READ, 'orders.read', 'catalogue.read']);
    serve(
      trip({
        deliveries: [
          tripDelivery({
            id: 'del-b',
            orderId: 'ord-2',
            orderNo: 'SO-000124',
            stopSequence: 2,
            retailer: { ...tripDelivery().retailer, id: 'ret-2', name: 'Cash Mart' },
            lines: [],
          }),
          tripDelivery(),
        ],
      }),
    );
    await renderRoute('/trips/trip-1');

    expect(await screen.findByRole('heading', { name: 'TR-000045' })).toBeInTheDocument();
    expect(screen.getByText('Planned')).toBeInTheDocument();
    await screen.findByRole('heading', { name: 'Cash Mart' });
    expect(screen.getAllByRole('heading', { level: 3 }).map((card) => card.textContent)).toEqual([
      'Rahman General Store',
      'Cash Mart',
    ]);
  });

  it('shows retailer name, address lines, a phone link and the lines with free goods marked', async () => {
    signInWith([...READ, 'orders.read', 'catalogue.read']);
    serve();
    await renderRoute('/trips/trip-1');

    const first = (
      await screen.findByRole('heading', { name: 'Rahman General Store' })
    ).closest<HTMLElement>('li')!;
    expect(within(first).getByText('Stop 1')).toBeInTheDocument();
    expect(within(first).getByText('12 Main Road')).toBeInTheDocument();
    expect(within(first).getByText('1216 Dhaka')).toBeInTheDocument();
    expect(within(first).getByRole('link', { name: '+8801711000000' })).toHaveAttribute(
      'href',
      'tel:+8801711000000',
    );
    expect(within(first).getByRole('link', { name: 'SO-000123' })).toHaveAttribute(
      'href',
      '/orders/ord-1',
    );
    const lines = within(first).getByRole('list', { name: 'Products for Rahman General Store' });
    expect(within(lines).getAllByText('Cola 250 ml')).toHaveLength(2);
    expect(within(lines).getByText('Free goods')).toBeInTheDocument();
    const second = screen.getByRole('heading', { name: 'Cash Mart' }).closest<HTMLElement>('li')!;
    expect(within(second).getByText('Stop 2')).toBeInTheDocument();
    expect(within(second).getByText('No address on file')).toBeInTheDocument();
    // Read-only users get no actions.
    for (const name of ['Edit', 'Change orders', 'Cancel trip', 'Dispatch']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });

  it('offers no actions on a dispatched trip, even to a manager', async () => {
    signInWith(MANAGER);
    serve(
      trip({
        status: 'DISPATCHED',
        dispatchedAt: '2026-12-16T03:15:00Z',
        deliveries: [tripDelivery({ orderStatus: 'DISPATCHED', status: 'DELIVERED' })],
      }),
    );
    await renderRoute('/trips/trip-1');

    await screen.findByRole('heading', { name: 'Rahman General Store' });
    expect(screen.getByText('On the road')).toBeInTheDocument();
    expect(screen.getByText('Delivered')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Dispatch' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  });

  it('edits driver, date and vehicle note with If-Match and sends only what changed', async () => {
    signInWith(MANAGER);
    const current = serve();
    const patches: { ifMatch: string | null; type: string | null; body: unknown }[] = [];
    server.use(
      http.patch(api('/delivery-trips/trip-1'), async ({ request }) => {
        patches.push({
          ifMatch: request.headers.get('If-Match'),
          type: request.headers.get('Content-Type'),
          body: await request.json(),
        });
        current.trip = trip({
          driverId: 'driver-2',
          driverName: 'Salma Akter',
          vehicleNote: null,
          version: 3,
        });
        return HttpResponse.json(current.trip);
      }),
    );
    await renderRoute('/trips/trip-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit TR-000045' });
    await within(dialog).findByRole('option', { name: 'Salma Akter' });
    await userEvent.selectOptions(within(dialog).getByLabelText('Driver'), 'Salma Akter');
    await userEvent.clear(within(dialog).getByLabelText('Vehicle note'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]?.ifMatch).toBe('"2"');
    expect(patches[0]?.type).toContain('merge-patch+json');
    expect(patches[0]?.body).toEqual({ driverId: 'driver-2', vehicleNote: null });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect((await screen.findAllByText('Salma Akter')).length).toBeGreaterThan(0);
  });

  it('shows a version conflict on edit instead of overwriting', async () => {
    signInWith(MANAGER);
    serve();
    server.use(http.patch(api('/delivery-trips/trip-1'), () => problem(412, 'VERSION_CONFLICT')));
    await renderRoute('/trips/trip-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit TR-000045' });
    await userEvent.type(within(dialog).getByLabelText('Vehicle note'), ' B');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
  });

  it('replaces the orders of a PLANNED trip', async () => {
    signInWith(MANAGER);
    const current = serve();
    const puts: unknown[] = [];
    server.use(
      http.put(api('/delivery-trips/trip-1/orders'), async ({ request }) => {
        puts.push(await request.json());
        current.trip = trip({
          deliveries: [
            tripDelivery(),
            tripDelivery({
              id: 'del-3',
              orderId: 'ord-3',
              orderNo: 'SO-000125',
              stopSequence: 2,
              retailer: { ...tripDelivery().retailer, id: 'ret-3', name: 'Dhaka Mart' },
            }),
          ],
        });
        return HttpResponse.json(current.trip);
      }),
    );
    await renderRoute('/trips/trip-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Change orders' }));
    const dialog = await screen.findByRole('dialog', { name: 'Orders on TR-000045' });
    const list = await within(dialog).findByRole('list', { name: 'Packed orders' });
    await waitFor(() =>
      expect(within(list).getByRole('checkbox', { name: /SO-000125/ })).toBeInTheDocument(),
    );
    expect(within(list).getByRole('checkbox', { name: /SO-000123/ })).toBeChecked();
    await userEvent.click(within(list).getByRole('checkbox', { name: /SO-000124/ }));
    await userEvent.click(within(list).getByRole('checkbox', { name: /SO-000125/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save orders' }));

    await waitFor(() => expect(puts).toEqual([{ orderIds: ['ord-1', 'ord-3'] }]));
    expect(
      await screen.findByRole('heading', { name: 'Rahman General Store' }),
    ).toBeInTheDocument();
  });

  it('cancels a PLANNED trip after confirmation', async () => {
    signInWith(MANAGER);
    const current = serve();
    const cancelled = vi.fn();
    server.use(
      http.post(api('/delivery-trips/trip-1/cancel'), () => {
        cancelled();
        current.trip = trip({ status: 'CANCELLED' });
        return HttpResponse.json(current.trip);
      }),
    );
    await renderRoute('/trips/trip-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Cancel trip' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Cancel TR-000045?' });
    expect(within(dialog).getByText(/Its orders stay packed/)).toBeInTheDocument();
    expect(cancelled).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel trip' }));

    await waitFor(() => expect(cancelled).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/This trip was cancelled\./)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Dispatch' })).not.toBeInTheDocument();
  });

  it('states the consequences before dispatching, then dispatches with an Idempotency-Key', async () => {
    signInWith(MANAGER);
    const current = serve();
    const dispatches: (string | null)[] = [];
    server.use(
      http.post(api('/delivery-trips/trip-1/dispatch'), ({ request }) => {
        dispatches.push(request.headers.get('Idempotency-Key'));
        current.trip = trip({
          status: 'DISPATCHED',
          dispatchedAt: '2026-12-16T03:15:00Z',
          deliveries: [tripDelivery({ orderStatus: 'DISPATCHED' })],
        });
        return HttpResponse.json(current.trip);
      }),
    );
    await renderRoute('/trips/trip-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Dispatch' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Dispatch TR-000045?' });
    expect(dialog).toHaveTextContent(
      'All 2 orders on this trip will be marked dispatched and their stock leaves the warehouse.',
    );
    expect(dispatches).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Dispatch trip' }));

    await waitFor(() => expect(dispatches).toHaveLength(1));
    expect(dispatches[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(await screen.findByText('On the road')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Dispatch' })).not.toBeInTheDocument();
  });

  it('lists the orders of TRIP_ORDER_NOT_PACKED and removes them from the trip', async () => {
    signInWith(MANAGER);
    const current = serve();
    const puts: unknown[] = [];
    server.use(
      http.post(api('/delivery-trips/trip-1/dispatch'), () =>
        problem(409, 'TRIP_ORDER_NOT_PACKED', { data: { orderIds: ['ord-2'] } }),
      ),
      http.put(api('/delivery-trips/trip-1/orders'), async ({ request }) => {
        puts.push(await request.json());
        current.trip = trip({ deliveries: [tripDelivery()], stopCount: 1 });
        return HttpResponse.json(current.trip);
      }),
    );
    await renderRoute('/trips/trip-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Dispatch' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Dispatch TR-000045?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Dispatch trip' }));

    const panel = (
      await screen.findByText('Some orders are no longer packed')
    ).closest<HTMLElement>('[role="alert"]')!;
    expect(within(panel).getByText('SO-000124')).toBeInTheDocument();
    expect(within(panel).queryByText('SO-000123')).not.toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    await userEvent.click(
      within(panel).getByRole('button', { name: 'Remove this order from the trip' }),
    );

    await waitFor(() => expect(puts).toEqual([{ orderIds: ['ord-1'] }]));
    await waitFor(() =>
      expect(screen.queryByText('Some orders are no longer packed')).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole('heading', { name: 'Cash Mart' })).not.toBeInTheDocument();
  });

  it('does not offer removal that would leave the trip empty', async () => {
    signInWith(MANAGER);
    serve(trip({ deliveries: [tripDelivery()], stopCount: 1 }));
    server.use(
      http.post(api('/delivery-trips/trip-1/dispatch'), () =>
        problem(409, 'TRIP_ORDER_NOT_PACKED', { data: { orderIds: ['ord-1'] } }),
      ),
    );
    await renderRoute('/trips/trip-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Dispatch' }));
    await userEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Dispatch trip' }),
    );

    expect(
      await screen.findByText('Removing them would leave the trip empty. Cancel the trip instead.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove this order from the trip' })).toBeDisabled();
  });

  it.each([
    ['TRIP_EMPTY', 422, 'Add at least one order to the trip.'],
    [
      'TRIP_INVALID_TRANSITION',
      409,
      "This trip can't be changed in its current status. Reload it.",
    ],
  ])('shows %s on dispatch', async (code, status, message) => {
    signInWith(MANAGER);
    serve();
    server.use(http.post(api('/delivery-trips/trip-1/dispatch'), () => problem(status, code)));
    await renderRoute('/trips/trip-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Dispatch' }));
    await userEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Dispatch trip' }),
    );
    expect(await screen.findByText(message)).toBeInTheDocument();
  });
});
