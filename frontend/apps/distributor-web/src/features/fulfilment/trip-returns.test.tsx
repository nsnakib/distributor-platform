import type { Trip } from '@distributor/api-client';
import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { lookups, signInWith } from '../../../test/fixtures';
import { trip, tripDelivery } from '../../../test/fulfilment-fixtures';
import { renderRoute } from '../../../test/render';
import { delivery } from '../../../test/return-fixtures';
import { server } from '../../../test/setup';
import { productHandlers } from '../../../test/stock-fixtures';

const MANAGER = ['trips.read', 'trips.manage', 'orders.read', 'catalogue.read'];

describe('Trip detail after dispatch (FE-6.03)', () => {
  beforeEach(() => authSession.reset());

  const serve = (initial: Trip) => {
    const current = { trip: initial };
    server.use(
      ...lookups(),
      ...productHandlers(),
      http.get(api('/delivery-trips/trip-1'), () => HttpResponse.json(current.trip)),
    );
    return current;
  };

  it('marks a dispatched trip returned and then offers the check-in', async () => {
    signInWith(MANAGER);
    const current = serve(
      trip({ status: 'DISPATCHED', deliveries: [tripDelivery({ status: 'DELIVERED' })] }),
    );
    const keys: (string | null)[] = [];
    server.use(
      http.post(api('/delivery-trips/trip-1/mark-returned'), ({ request }) => {
        keys.push(request.headers.get('Idempotency-Key'));
        current.trip = trip({ status: 'RETURNED', deliveries: current.trip.deliveries });
        return HttpResponse.json(current.trip);
      }),
    );
    await renderRoute('/trips/trip-1');

    expect(screen.queryByRole('link', { name: 'Check in' })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Mark returned' }));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mark returned' }));

    await waitFor(() => expect(keys).toHaveLength(1));
    const link = await screen.findByRole('link', { name: 'Check in' });
    expect(link).toHaveAttribute('href', '/delivery-trips/trip-1/check-in');
    expect(screen.queryByRole('button', { name: 'Mark returned' })).not.toBeInTheDocument();
    expect(screen.getByText('Waiting for check-in')).toBeInTheDocument();
  });

  it('names the pending stops when the trip cannot be marked returned', async () => {
    signInWith(MANAGER);
    serve(
      trip({
        status: 'DISPATCHED',
        deliveries: [
          tripDelivery({ status: 'DELIVERED' }),
          tripDelivery({
            id: 'del-2',
            orderId: 'ord-2',
            orderNo: 'SO-000124',
            stopSequence: 2,
            retailer: { ...tripDelivery().retailer, id: 'ret-2', name: 'Cash Mart' },
            lines: [],
          }),
        ],
      }),
    );
    server.use(
      http.post(api('/delivery-trips/trip-1/mark-returned'), () =>
        problem(409, 'DELIVERIES_UNRESOLVED', { data: { deliveryIds: ['del-2'] } }),
      ),
    );
    await renderRoute('/trips/trip-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Mark returned' }));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mark returned' }));

    const alert = await screen.findByText(/Some stops on this trip are still pending/);
    const list = within(alert.closest<HTMLElement>('[role="alert"]')!).getByRole('list', {
      name: 'Stops still pending',
    });
    expect(within(list).getByText(/Stop 2 · Cash Mart · SO-000124/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Cash Mart' }).closest('li')).toHaveAttribute(
      'data-unresolved',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Mark returned' })).toBeInTheDocument();
  });

  it('shows no mark-returned or check-in action without trips.manage', async () => {
    signInWith(['trips.read', 'orders.read']);
    serve(trip({ status: 'RETURNED', deliveries: [tripDelivery({ status: 'DELIVERED' })] }));
    await renderRoute('/trips/trip-1');
    await screen.findByRole('heading', { name: 'Rahman General Store' });
    expect(screen.queryByRole('link', { name: 'Check in' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark returned' })).not.toBeInTheDocument();
  });

  it('links a closed trip to its check-in result', async () => {
    signInWith(MANAGER);
    serve(trip({ status: 'CLOSED', deliveries: [tripDelivery({ status: 'DELIVERED' })] }));
    await renderRoute('/trips/trip-1');
    expect(await screen.findByRole('link', { name: 'View check-in result' })).toHaveAttribute(
      'href',
      '/delivery-trips/trip-1/check-in',
    );
  });

  it('loads a stop outcome only when it is expanded: invoice, amount and line outcomes', async () => {
    signInWith(MANAGER);
    serve(
      trip({
        status: 'DISPATCHED',
        deliveries: [
          tripDelivery({ status: 'PARTIALLY_DELIVERED' }),
          tripDelivery({
            id: 'del-2',
            orderId: 'ord-2',
            orderNo: 'SO-000124',
            stopSequence: 2,
            status: 'PENDING',
            retailer: { ...tripDelivery().retailer, id: 'ret-2', name: 'Cash Mart' },
            lines: [],
          }),
        ],
      }),
    );
    const requested: string[] = [];
    server.use(
      http.get(api('/deliveries/del-1'), () => {
        requested.push('del-1');
        return HttpResponse.json(delivery());
      }),
    );
    await renderRoute('/trips/trip-1');

    await screen.findByRole('heading', { name: 'Rahman General Store' });
    // Only the resolved stop has an outcome; nothing is fetched yet.
    expect(screen.getAllByRole('button', { name: 'Show outcome' })).toHaveLength(1);
    expect(requested).toHaveLength(0);

    await userEvent.click(screen.getByRole('button', { name: 'Show outcome' }));
    expect(await screen.findByText('INV-000077')).toBeInTheDocument();
    expect(screen.getByText(/2,200\.00/)).toBeInTheDocument();
    expect(screen.getByText('A. Rahman')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Outcome per product' });
    expect(within(table).getByText('Short')).toBeInTheDocument();
    expect(requested).toEqual(['del-1']);
  });
});
