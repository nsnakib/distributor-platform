import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { renderRoute } from '../../../test/render';
import { api, get, json, problem, send, use, waitForCalls } from '../../../test/helpers';
import {
  bdt,
  ID,
  notificationFixture,
  orderDetail,
  orderSummary,
  page,
  returnFixture,
  signIn,
} from '../../../test/fixtures';

const delivered = () =>
  orderDetail({ status: 'DELIVERED', displayStatus: 'DELIVERED', allowedActions: [] });

/** Delivered orders for the picker; the other statuses have none. */
const deliveredOrders = () =>
  http.get(api('/portal/orders'), ({ request }) => {
    const status = new URL(request.url).searchParams.get('status');
    return HttpResponse.json(
      page(
        status === 'DELIVERED'
          ? [orderSummary({ status: 'DELIVERED', displayStatus: 'DELIVERED' })]
          : [],
      ),
    );
  });

const submit = () => screen.getByRole('button', { name: 'Send return request' });

describe('Returns list', () => {
  it('shows each return with its status and the pickup note while it is open', async () => {
    signIn();
    use(
      get(
        '/portal/returns',
        page([
          returnFixture(),
          returnFixture({ id: 'r4', returnNo: 'RET-4', status: 'APPROVED' }),
          returnFixture({
            id: 'r2',
            returnNo: 'RET-2',
            status: 'REJECTED',
            rejectionReason: 'Opened packs',
          }),
          returnFixture({
            id: 'r3',
            returnNo: 'RET-3',
            status: 'RECEIVED',
            creditNote: {
              id: 'c1',
              creditNoteNo: 'CN-1',
              amount: bdt(5000),
              effectiveDate: '2026-12-22',
            } as never,
          }),
        ]),
      ),
    );
    await renderRoute('/returns');
    expect(await screen.findByText('RET-000401')).toBeInTheDocument();
    expect(screen.getByText('Requested')).toBeInTheDocument();
    expect(screen.getByText('Not accepted')).toBeInTheDocument();
    expect(screen.getByText('Reason: Opened packs')).toBeInTheDocument();
    expect(screen.getByText('Credit note value: BDT 50.00')).toBeInTheDocument();
    expect(
      screen.getAllByText(
        'Your driver or sales representative collects the goods on the next visit.',
      ).length,
    ).toBeGreaterThan(0);
  });

  it('has an empty state with the way to request a return', async () => {
    signIn();
    use(get('/portal/returns', page([])));
    await renderRoute('/returns');
    expect(await screen.findByText('No returns yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Request a return' })).toHaveAttribute(
      'href',
      '/returns/new',
    );
  });
});

describe('Request a return', () => {
  it('says there is nothing to return when no order was delivered', async () => {
    signIn();
    use(http.get(api('/portal/orders'), () => HttpResponse.json(page([]))));
    await renderRoute('/returns/new');
    expect(await screen.findByText('Nothing to return yet')).toBeInTheDocument();
  });

  it('lets the retailer pick a delivered order, which goes into the URL', async () => {
    signIn();
    use(deliveredOrders(), get(`/portal/orders/${ID.order}`, delivered()));
    const view = await renderRoute('/returns/new');
    await screen.findByRole('option', { name: 'SO-000101' });
    await userEvent.selectOptions(screen.getByLabelText('Which delivery is it from?'), ID.order);
    await waitFor(() => expect(view.location().search).toBe(`?orderId=${ID.order}`));
    expect(await screen.findByText('Ordered: 24 Piece (24 single items)')).toBeInTheDocument();
  });

  it('asks for at least one item and a reason before sending', async () => {
    signIn();
    const post = vi.fn();
    use(
      deliveredOrders(),
      get(`/portal/orders/${ID.order}`, delivered()),
      send('post', '/portal/returns', () => json(returnFixture(), 201), post),
    );
    await renderRoute(`/returns/new?orderId=${ID.order}`);
    await screen.findByText('Which items?');
    await userEvent.click(submit());
    expect(
      await screen.findByText('Choose at least one item and how many to return.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Choose a reason.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('cannot return more than was ordered', async () => {
    signIn();
    use(deliveredOrders(), get(`/portal/orders/${ID.order}`, delivered()));
    await renderRoute(`/returns/new?orderId=${ID.order}`);
    const quantity = await screen.findByLabelText('Quantity: Cola 250 ml');
    await userEvent.clear(quantity);
    await userEvent.type(quantity, '999');
    await userEvent.tab();
    expect(screen.getByLabelText('Quantity: Cola 250 ml')).toHaveValue('24');
  });

  it('sends the chosen quantities, condition and reason with an Idempotency-Key', async () => {
    signIn();
    const post = vi.fn();
    use(
      deliveredOrders(),
      get(`/portal/orders/${ID.order}`, delivered()),
      send('post', '/portal/returns', () => json(returnFixture(), 201), post),
      get('/portal/returns', page([returnFixture()])),
    );
    const view = await renderRoute(`/returns/new?orderId=${ID.order}`);
    await userEvent.click(await screen.findByRole('button', { name: 'More: Cola 250 ml' }));
    await userEvent.click(screen.getByRole('button', { name: 'More: Cola 250 ml' }));
    await userEvent.selectOptions(screen.getByLabelText('Condition'), 'DAMAGED');
    await userEvent.selectOptions(screen.getByLabelText('Why are you returning it?'), 'EXPIRED');
    await userEvent.click(submit());

    await waitForCalls(post);
    const [body, request] = post.mock.calls[0] as [Record<string, unknown>, Request];
    expect(body).toEqual({
      orderId: ID.order,
      lines: [
        {
          orderLineId: '0193e0c0-0000-7000-8000-0000000000f1',
          quantityBase: 2,
          condition: 'DAMAGED',
        },
      ],
      reason: 'Expired',
    });
    expect(request.headers.get('Idempotency-Key')).toBeTruthy();
    await waitFor(() => expect(view.location().pathname).toBe('/returns'));
  });

  it('names the return window in days when it has closed (RETURN_WINDOW_EXPIRED)', async () => {
    signIn();
    use(
      deliveredOrders(),
      get(`/portal/orders/${ID.order}`, delivered()),
      send('post', '/portal/returns', () =>
        problem(422, 'RETURN_WINDOW_EXPIRED', { data: { returnWindowDays: 7 } }),
      ),
    );
    await renderRoute(`/returns/new?orderId=${ID.order}`);
    await userEvent.click(await screen.findByRole('button', { name: 'More: Cola 250 ml' }));
    await userEvent.selectOptions(screen.getByLabelText('Why are you returning it?'), 'DAMAGED');
    await userEvent.click(submit());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Returns are only accepted within 7 days after delivery, and that time has passed. Please call your distributor.',
    );
  });

  it('explains RETURN_QUANTITY_EXCEEDS_DELIVERED in plain words', async () => {
    signIn();
    use(
      deliveredOrders(),
      get(`/portal/orders/${ID.order}`, delivered()),
      send('post', '/portal/returns', () => problem(422, 'RETURN_QUANTITY_EXCEEDS_DELIVERED')),
    );
    await renderRoute(`/returns/new?orderId=${ID.order}`);
    await userEvent.click(await screen.findByRole('button', { name: 'More: Cola 250 ml' }));
    await userEvent.selectOptions(screen.getByLabelText('Why are you returning it?'), 'OTHER');
    await userEvent.click(submit());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You are returning more than was delivered',
    );
  });

  it('refuses an order that was not delivered', async () => {
    signIn();
    use(deliveredOrders(), get(`/portal/orders/${ID.order}`, orderDetail()));
    await renderRoute(`/returns/new?orderId=${ID.order}`);
    expect(
      await screen.findByText('You can only return items from an order that was delivered.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send return request' })).toBeNull();
  });
});

describe('Notifications', () => {
  it('lists notifications and marks the unread ones for screen readers', async () => {
    signIn();
    use(
      get(
        '/portal/notifications',
        page([
          notificationFixture(),
          notificationFixture({
            id: 'n2',
            title: 'Order delivered',
            readAt: '2026-12-21T09:00:00Z',
          }),
        ]),
      ),
    );
    await renderRoute('/notifications');
    expect(await screen.findByText('Order on its way')).toBeInTheDocument();
    expect(screen.getByText('(new)')).toBeInTheDocument();
    expect(screen.getByText('Order delivered')).toBeInTheDocument();
    expect(screen.getAllByText('(new)')).toHaveLength(1);
  });

  it('has an empty state and an error state with retry', async () => {
    signIn();
    use(get('/portal/notifications', page([])));
    const view = await renderRoute('/notifications');
    expect(await screen.findByText('No notifications yet')).toBeInTheDocument();
    view.unmount();
    use(http.get(api('/portal/notifications'), () => problem(500, 'INTERNAL_ERROR')));
    await renderRoute('/notifications');
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});
