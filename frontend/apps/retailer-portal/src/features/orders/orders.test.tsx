import { onlineManager } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { renderRoute } from '../../../test/render';
import { api, get, heading, json, problem, send, use, waitForCalls } from '../../../test/helpers';
import {
  bdt,
  cartLine,
  cartWith,
  ID,
  invoiceFixture,
  orderDetail,
  orderSummary,
  page,
  signIn,
} from '../../../test/fixtures';

const second = () =>
  orderSummary({
    id: '0193e0c0-0000-7000-8000-000000000102',
    orderNo: 'SO-000102',
    status: 'ON_HOLD',
    displayStatus: 'UNDER_REVIEW',
    total: bdt(99000),
  });

describe('Orders list', () => {
  it('lists orders with number, status in retailer words, date and total', async () => {
    signIn();
    use(get('/portal/orders', page([orderSummary(), second()])));
    await renderRoute('/orders');
    const rows = await screen.findAllByRole('listitem');
    expect(await screen.findByText('SO-000101')).toBeInTheDocument();
    expect(screen.getByText('SO-000102')).toBeInTheDocument();
    // ON_HOLD is shown as "Under review", never as "on hold".
    expect(screen.getAllByText('Under review').length).toBeGreaterThan(0);
    expect(screen.queryByText(/on hold/i)).toBeNull();
    expect(rows.length).toBeGreaterThan(2);
    expect(screen.getByText('BDT 990.00')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Invoices' })).toHaveAttribute('href', '/invoices');
  });

  it('keeps the status filter in the URL and asks the API for it', async () => {
    signIn();
    const spy = vi.fn<(params: URLSearchParams, request: Request) => void>();
    use(get('/portal/orders', page([orderSummary()]), spy));
    const view = await renderRoute('/orders');
    await screen.findByText('SO-000101');
    await userEvent.click(screen.getByRole('button', { name: 'Under review' }));
    await waitFor(() => expect(view.location().search).toBe('?status=ON_HOLD'));
    await waitFor(() =>
      expect(spy.mock.calls.some(([params]) => params.get('status') === 'ON_HOLD')).toBe(true),
    );
    expect(screen.getByRole('button', { name: 'Under review' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await userEvent.click(screen.getByRole('button', { name: 'All' }));
    await waitFor(() => expect(view.location().search).toBe(''));
  });

  it('starts from the filter in the URL', async () => {
    signIn();
    const spy = vi.fn<(params: URLSearchParams, request: Request) => void>();
    use(get('/portal/orders', page([]), spy));
    await renderRoute('/orders?status=DELIVERED');
    expect(await screen.findByText('No orders with this status')).toBeInTheDocument();
    expect(spy.mock.calls[0]?.[0].get('status')).toBe('DELIVERED');
  });

  it('shows a helpful empty state', async () => {
    signIn();
    use(get('/portal/orders', page([])));
    await renderRoute('/orders');
    expect(await screen.findByText('No orders yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse the catalogue' })).toBeInTheDocument();
  });

  it('loads more orders with the cursor', async () => {
    signIn();
    const spy = vi.fn();
    use(
      http.get(api('/portal/orders'), ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor');
        spy(cursor);
        return HttpResponse.json(cursor ? page([second()]) : page([orderSummary()], 'c2'));
      }),
    );
    await renderRoute('/orders');
    await screen.findByText('SO-000101');
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('SO-000102')).toBeInTheDocument();
    expect(spy).toHaveBeenLastCalledWith('c2');
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('shows an error with retry', async () => {
    signIn();
    use(http.get(api('/portal/orders'), () => problem(500, 'INTERNAL_ERROR')));
    await renderRoute('/orders');
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on our side');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('shows an offline state instead of a spinner without a connection', async () => {
    signIn();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    onlineManager.setOnline(false);
    try {
      await renderRoute('/orders');
      expect(await screen.findByText('No connection')).toBeInTheDocument();
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('"Order again" puts the lines in the cart and opens it, noting skipped products', async () => {
    signIn();
    const post = vi.fn();
    use(
      get('/portal/orders', page([orderSummary()])),
      send(
        'post',
        `/portal/orders/${ID.order}/reorder`,
        () => json(cartWith([cartLine()], { skippedProductIds: [ID.juice] })),
        post,
      ),
    );
    const view = await renderRoute('/orders');
    await userEvent.click(await screen.findByRole('button', { name: 'Order again: SO-000101' }));
    await waitFor(() => expect(view.location().pathname).toBe('/cart'));
    expect(
      await screen.findByText('1 product is no longer available and was left out.'),
    ).toBeInTheDocument();
    expect(post).toHaveBeenCalledOnce();
  });

  it('says why "Order again" failed', async () => {
    signIn();
    use(
      get('/portal/orders', page([orderSummary()])),
      send('post', `/portal/orders/${ID.order}/reorder`, () => problem(503, 'SERVICE_UNAVAILABLE')),
    );
    await renderRoute('/orders');
    await userEvent.click(await screen.findByRole('button', { name: 'Order again: SO-000101' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The service is unavailable right now',
    );
  });
});

describe('Order detail and tracking', () => {
  const detail = (overrides = {}) => get(`/portal/orders/${ID.order}`, orderDetail(overrides));

  it('shows the timeline with times and the steps still to come', async () => {
    signIn();
    use(
      detail({
        status: 'ACCEPTED',
        displayStatus: 'ACCEPTED',
        timeline: [
          { at: '2026-12-20T09:00:00Z', status: 'SUBMITTED', displayStatus: 'SUBMITTED' },
          { at: '2026-12-20T10:00:00Z', status: 'ACCEPTED', displayStatus: 'ACCEPTED' },
        ],
        allowedActions: [],
      }),
    );
    await renderRoute(`/orders/${ID.order}`);
    expect(await heading('SO-000101')).toBeInTheDocument();
    const timeline = screen.getByRole('list', { name: 'Order progress' });
    expect(within(timeline).getByText('Placed')).toBeInTheDocument();
    expect(within(timeline).getByText('Confirmed')).toBeInTheDocument();
    expect(within(timeline).getByText('On the way')).toBeInTheDocument();
    expect(within(timeline).getByText('Delivered')).toBeInTheDocument();
  });

  it('lists items including free ones and the total', async () => {
    signIn();
    use(
      detail({
        discountTotal: bdt(6000),
        lines: [
          {
            ...orderDetail().lines[0]!,
          },
          {
            ...orderDetail().lines[0]!,
            id: 'free-1',
            productName: 'Mango Juice 1 L',
            quantity: 1,
            isFree: true,
          },
        ],
      }),
    );
    await renderRoute(`/orders/${ID.order}`);
    expect(await screen.findByText('Cola 250 ml × 24 Piece')).toBeInTheDocument();
    expect(screen.getByText('Mango Juice 1 L × 1 Piece (free)')).toBeInTheDocument();
    expect(screen.getByText('−BDT 60.00')).toBeInTheDocument();
  });

  it('shows the delivery and the invoice once delivered, and offers a return', async () => {
    signIn();
    use(
      detail({
        status: 'DELIVERED',
        displayStatus: 'DELIVERED',
        allowedActions: [],
        delivery: {
          status: 'DELIVERED',
          occurredAt: '2026-12-21T12:00:00Z',
          invoiceNo: 'INV-000201',
          invoiceTotal: bdt(60000),
        },
      }),
    );
    await renderRoute(`/orders/${ID.order}`);
    expect(await screen.findByText('INV-000201')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Request a return' })).toHaveAttribute(
      'href',
      `/returns/new?orderId=${ID.order}`,
    );
    expect(screen.queryByRole('button', { name: 'Cancel this order' })).toBeNull();
  });

  it('shows the under-review note for an order on hold', async () => {
    signIn();
    use(detail({ status: 'ON_HOLD', displayStatus: 'UNDER_REVIEW' }));
    await renderRoute(`/orders/${ID.order}`);
    expect(
      await screen.findByText('Under review. Your distributor will confirm this order soon.'),
    ).toBeInTheDocument();
  });

  it('shows the reason when the order was not accepted', async () => {
    signIn();
    use(
      detail({
        status: 'REJECTED',
        displayStatus: 'REJECTED',
        statusReason: 'Outside delivery area',
        allowedActions: [],
      }),
    );
    await renderRoute(`/orders/${ID.order}`);
    expect(await screen.findByText('Outside delivery area')).toBeInTheDocument();
  });

  it('offers cancel only when the order allows it, after a confirmation', async () => {
    signIn();
    const cancel = vi.fn();
    let cancelled = false;
    use(
      http.get(api(`/portal/orders/${ID.order}`), () =>
        HttpResponse.json(
          cancelled
            ? orderDetail({ status: 'CANCELLED', displayStatus: 'CANCELLED', allowedActions: [] })
            : orderDetail(),
        ),
      ),
      send(
        'post',
        `/portal/orders/${ID.order}/cancel`,
        () => {
          cancelled = true;
          return json(orderDetail({ status: 'CANCELLED', displayStatus: 'CANCELLED' }));
        },
        cancel,
      ),
    );
    await renderRoute(`/orders/${ID.order}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel this order' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Cancel this order?');
    expect(cancel).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Yes, cancel the order' }));
    await waitForCalls(cancel);
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Cancel this order' })).toBeNull(),
    );
    expect(screen.getAllByText('Cancelled').length).toBeGreaterThan(0);
  });

  it('keeping the order sends nothing', async () => {
    signIn();
    const cancel = vi.fn();
    use(
      detail(),
      send('post', `/portal/orders/${ID.order}/cancel`, () => json(orderDetail()), cancel),
    );
    await renderRoute(`/orders/${ID.order}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel this order' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Keep the order' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(cancel).not.toHaveBeenCalled();
  });

  it('explains when the order was confirmed meanwhile (ORDER_INVALID_TRANSITION) and drops cancel', async () => {
    signIn();
    let accepted = false;
    use(
      http.get(api(`/portal/orders/${ID.order}`), () =>
        HttpResponse.json(
          accepted
            ? orderDetail({ status: 'ACCEPTED', displayStatus: 'ACCEPTED', allowedActions: [] })
            : orderDetail(),
        ),
      ),
      send('post', `/portal/orders/${ID.order}/cancel`, () => {
        accepted = true;
        return problem(409, 'ORDER_INVALID_TRANSITION');
      }),
    );
    await renderRoute(`/orders/${ID.order}`);
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel this order' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Yes, cancel the order' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent(/already moved on/);
    await userEvent.click(screen.getByRole('button', { name: 'Keep the order' }));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Cancel this order' })).toBeNull(),
    );
  });

  it('shows not found for an unknown order', async () => {
    signIn();
    use(http.get(api(`/portal/orders/${ID.order}`), () => problem(404, 'NOT_FOUND')));
    await renderRoute(`/orders/${ID.order}`);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});

describe('Invoices', () => {
  it('lists invoices with a link to the order', async () => {
    signIn();
    use(get('/portal/invoices', page([invoiceFixture()])));
    await renderRoute('/invoices');
    expect(await screen.findByText('INV-000201')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'For order SO-000101' })).toHaveAttribute(
      'href',
      `/orders/${ID.order}`,
    );
  });

  it('shows an empty state', async () => {
    signIn();
    use(get('/portal/invoices', page([])));
    await renderRoute('/invoices');
    expect(await screen.findByText('No invoices yet')).toBeInTheDocument();
  });

  it('shows nothing (no zero) when the distributor hides balances', async () => {
    signIn();
    use(http.get(api('/portal/invoices'), () => problem(404, 'NOT_FOUND')));
    await renderRoute('/invoices');
    expect(await screen.findByText('This is not available for your shop.')).toBeInTheDocument();
  });
});
