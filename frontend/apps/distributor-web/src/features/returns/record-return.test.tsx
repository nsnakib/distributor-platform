import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { page, signInWith } from '../../../test/fixtures';
import { order } from '../../../test/order-fixtures';
import { renderRoute } from '../../../test/render';
import { delivery, ret, returnLine } from '../../../test/return-fixtures';
import { server } from '../../../test/setup';

const PERMISSIONS = ['orders.read', 'returns.request', 'trips.read'];

/** A delivered order, its delivery (48 of line-1 delivered) and one earlier return of 8. */
const serve = (status: 'DELIVERED' | 'PARTIALLY_DELIVERED' | 'ACCEPTED' = 'DELIVERED') => {
  server.use(
    http.get(api('/orders/ord-1'), () => HttpResponse.json(order({ status, allowedActions: [] }))),
    http.get(api('/orders/ord-1/history'), () => HttpResponse.json({ items: [] })),
    http.get(api('/deliveries'), () => HttpResponse.json(page([delivery({ lines: undefined })]))),
    http.get(api('/deliveries/del-1'), () =>
      HttpResponse.json(
        delivery({
          lines: [{ ...delivery().lines[0]!, orderLineId: 'line-1', deliveredBase: 48 }],
        }),
      ),
    ),
    http.get(api('/returns'), () =>
      HttpResponse.json(
        page([
          ret({
            status: 'RECEIVED',
            lines: [returnLine({ orderLineId: 'line-1', quantityBase: 8 })],
          }),
        ]),
      ),
    ),
  );
};

describe('Record a return on the order detail (FE-6.04)', () => {
  beforeEach(() => authSession.reset());

  it('caps quantities at delivered minus earlier returns and posts the return', async () => {
    signInWith(PERMISSIONS);
    serve();
    const posts: { key: string | null; body: unknown }[] = [];
    server.use(
      http.post(api('/returns'), async ({ request }) => {
        posts.push({ key: request.headers.get('Idempotency-Key'), body: await request.json() });
        return HttpResponse.json(ret({ id: 'ret-new', returnNo: 'RET-000050' }), { status: 201 });
      }),
      http.get(api('/returns/ret-new'), () =>
        HttpResponse.json(ret({ id: 'ret-new', returnNo: 'RET-000050' })),
      ),
    );
    await renderRoute('/orders/ord-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Record a return' }));
    const dialog = await screen.findByRole('dialog', { name: 'Record a return for SO-000123' });
    expect(await within(dialog).findByText('Up to 40 can be returned')).toBeInTheDocument();

    const quantity = within(dialog).getByLabelText('Quantity of Cola 250 ml');
    // Nothing chosen yet.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record return' }));
    expect(
      await within(dialog).findByText('Enter a quantity for at least one product.'),
    ).toBeInTheDocument();
    expect(posts).toHaveLength(0);

    await userEvent.type(quantity, '41');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record return' }));
    expect(await within(dialog).findByText('At most 40 can be returned.')).toBeInTheDocument();
    expect(posts).toHaveLength(0);

    await userEvent.clear(quantity);
    await userEvent.type(quantity, '1.5');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record return' }));
    expect(
      await within(dialog).findByText('Enter a whole number of 1 or more.'),
    ).toBeInTheDocument();

    await userEvent.clear(quantity);
    await userEvent.type(quantity, '40');
    await userEvent.selectOptions(
      within(dialog).getByLabelText('Condition of Cola 250 ml'),
      'Damaged',
    );
    await userEvent.type(within(dialog).getByLabelText('Reason (optional)'), 'Leaking cans');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record return' }));

    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]?.body).toEqual({
      orderId: 'ord-1',
      lines: [{ orderLineId: 'line-1', quantityBase: 40, condition: 'DAMAGED' }],
      reason: 'Leaking cans',
    });
    expect(posts[0]?.key).toBeTruthy();
    // Opens the new return.
    expect(await screen.findByRole('heading', { name: 'RET-000050' })).toBeInTheDocument();
  });

  it('shows the server refusal for a quantity it rejects', async () => {
    signInWith(PERMISSIONS);
    serve('PARTIALLY_DELIVERED');
    server.use(http.post(api('/returns'), () => problem(422, 'RETURN_QUANTITY_EXCEEDS_DELIVERED')));
    await renderRoute('/orders/ord-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Record a return' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Up to 40 can be returned');
    await userEvent.type(within(dialog).getByLabelText('Quantity of Cola 250 ml'), '5');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record return' }));
    expect(
      await within(dialog).findByText(/more than was delivered and not yet returned/),
    ).toBeInTheDocument();
  });

  it('falls back to the ordered quantity without trips.read', async () => {
    signInWith(['orders.read', 'returns.request']);
    serve();
    await renderRoute('/orders/ord-1');
    await userEvent.click(await screen.findByRole('button', { name: 'Record a return' }));
    const dialog = await screen.findByRole('dialog');
    // Ordered 264 base units, 8 already claimed.
    expect(await within(dialog).findByText('Up to 256 can be returned')).toBeInTheDocument();
  });

  it('is hidden without returns.request and for orders that are not delivered', async () => {
    signInWith(['orders.read']);
    serve();
    await renderRoute('/orders/ord-1');
    await screen.findByRole('heading', { name: 'SO-000123' });
    expect(screen.queryByRole('button', { name: 'Record a return' })).not.toBeInTheDocument();
  });

  it('is hidden for an order that is not delivered', async () => {
    signInWith(PERMISSIONS);
    serve('ACCEPTED');
    await renderRoute('/orders/ord-1');
    await screen.findByRole('heading', { name: 'SO-000123' });
    expect(screen.queryByRole('button', { name: 'Record a return' })).not.toBeInTheDocument();
  });
});
