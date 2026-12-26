import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { signInWith } from '../../../test/fixtures';
import { order } from '../../../test/order-fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';

const PERMISSIONS = ['orders.read', 'orders.reschedule', 'trips.read'];

const serve = (status = 'DELIVERY_FAILED') =>
  server.use(
    http.get(api('/orders/ord-1'), () =>
      HttpResponse.json(order({ status: status as never, allowedActions: [] })),
    ),
    http.get(api('/orders/ord-1/history'), () => HttpResponse.json({ items: [] })),
  );

describe('Reschedule a failed delivery (FE-6.04)', () => {
  beforeEach(() => authSession.reset());

  it('puts the order back to packed and shows it', async () => {
    signInWith(PERMISSIONS);
    let current = 'DELIVERY_FAILED';
    const keys: (string | null)[] = [];
    server.use(
      http.get(api('/orders/ord-1'), () =>
        HttpResponse.json(order({ status: current as never, allowedActions: [] })),
      ),
      http.get(api('/orders/ord-1/history'), () => HttpResponse.json({ items: [] })),
      http.post(api('/orders/ord-1/reschedule'), ({ request }) => {
        keys.push(request.headers.get('Idempotency-Key'));
        current = 'PACKED';
        return HttpResponse.json(order({ status: 'PACKED', allowedActions: [] }));
      }),
    );
    await renderRoute('/orders/ord-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Reschedule' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reschedule SO-000123?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reschedule' }));

    await waitFor(() => expect(keys).toHaveLength(1));
    expect(keys[0]).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText('Packed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reschedule' })).not.toBeInTheDocument();
  });

  it('explains that the trip is not checked in yet and points to the trips', async () => {
    signInWith(PERMISSIONS);
    serve();
    server.use(
      http.post(api('/orders/ord-1/reschedule'), () =>
        problem(409, 'ORDER_DELIVERY_RETURN_PENDING'),
      ),
    );
    await renderRoute('/orders/ord-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Reschedule' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reschedule' }));

    expect(
      await within(dialog).findByText('The failed trip is not checked in yet'),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('link', { name: 'Open trips waiting for check-in' }),
    ).toHaveAttribute('href', '/trips?status=RETURNED');
  });

  it('lists the products that are short with what is available', async () => {
    signInWith(PERMISSIONS);
    serve();
    server.use(
      http.post(api('/orders/ord-1/reschedule'), () =>
        problem(422, 'STOCK_INSUFFICIENT', {
          errors: [
            {
              pointer: '/lines/0',
              code: 'STOCK_INSUFFICIENT',
              detail: 'Short.',
              data: { productId: 'prod-1', requestedBase: 264, availableBase: 100 },
            },
          ],
        }),
      ),
    );
    await renderRoute('/orders/ord-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Reschedule' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reschedule' }));

    expect(
      await within(dialog).findByText('Not enough stock to reserve this order again'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Cola 250 ml')).toBeInTheDocument();
    expect(within(dialog).getByText('Only 100 available (base units)')).toBeInTheDocument();
  });

  it('is only offered to people with orders.reschedule, for failed deliveries', async () => {
    signInWith(['orders.read']);
    serve();
    await renderRoute('/orders/ord-1');
    await screen.findByRole('heading', { name: 'SO-000123' });
    expect(screen.queryByRole('button', { name: 'Reschedule' })).not.toBeInTheDocument();
  });

  it('is not offered for an order that did not fail', async () => {
    signInWith(PERMISSIONS);
    serve('ACCEPTED');
    await renderRoute('/orders/ord-1');
    await screen.findByRole('heading', { name: 'SO-000123' });
    expect(screen.queryByRole('button', { name: 'Reschedule' })).not.toBeInTheDocument();
  });
});
