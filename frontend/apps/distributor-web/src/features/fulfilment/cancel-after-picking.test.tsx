import { authSession } from '@distributor/api-client';
import { api } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { signInWith } from '../../../test/fixtures';
import { order } from '../../../test/order-fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';
import type { Order } from '@distributor/api-client';

const serve = (data: Order) =>
  server.use(
    http.get(api('/orders/ord-1'), () => HttpResponse.json(data)),
    http.get(api('/orders/ord-1/history'), () =>
      HttpResponse.json({ items: [], nextCursor: null }),
    ),
  );

describe('Cancelling an order after picking started (FE-5.02)', () => {
  beforeEach(() => authSession.reset());

  it.each(['PICKING', 'PACKED'] as const)(
    'asks for a reason and explains the put-away when a %s order is cancelled',
    async (status) => {
      signInWith(['orders.read', 'orders.cancel.fulfilment']);
      const cancel = vi.fn(async ({ request }: { request: Request }) => {
        expect(request.headers.get('If-Match')).toBe('"3"');
        expect(await request.json()).toEqual({ reason: 'Retailer closed the shop' });
        return HttpResponse.json(order({ status: 'CANCELLED', allowedActions: [] }));
      });
      serve(order({ status, allowedActions: ['cancel'], version: 3 }));
      server.use(http.post(api('/orders/ord-1/cancel'), cancel));
      await renderRoute('/orders/ord-1');

      await userEvent.click(await screen.findByRole('button', { name: 'Cancel order' }));
      const dialog = await screen.findByRole('dialog', { name: 'Cancel SO-000123?' });
      expect(
        within(dialog).getByText(
          'Goods already picked go back on the shelf (put-away) and the pick task is cancelled. A reason is required.',
        ),
      ).toBeInTheDocument();

      await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel order' }));
      expect(await within(dialog).findByText('This field is required.')).toBeInTheDocument();
      expect(cancel).not.toHaveBeenCalled();

      await userEvent.type(within(dialog).getByLabelText('Reason'), 'Retailer closed the shop');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel order' }));
      await waitFor(() => expect(cancel).toHaveBeenCalledTimes(1));
    },
  );

  it('does not show the put-away note when cancelling an order that is not picked yet', async () => {
    signInWith(['orders.read', 'orders.cancel.accepted']);
    serve(order({ status: 'ACCEPTED', allowedActions: ['cancel'] }));
    await renderRoute('/orders/ord-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Cancel order' }));
    const dialog = await screen.findByRole('dialog', { name: 'Cancel SO-000123?' });
    expect(within(dialog).queryByText(/put-away/)).not.toBeInTheDocument();
  });

  it.each(['PICKING', 'PACKED'] as const)(
    'hides cancel for a %s order without orders.cancel.fulfilment',
    async (status) => {
      signInWith(['orders.read', 'orders.cancel.accepted', 'orders.approve']);
      serve(order({ status, allowedActions: ['cancel'] }));
      await renderRoute('/orders/ord-1');

      await screen.findByRole('heading', { name: 'SO-000123' });
      expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument();
    },
  );
});
