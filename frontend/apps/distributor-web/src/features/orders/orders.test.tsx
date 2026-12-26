import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { page, signInWith } from '../../../test/fixtures';
import {
  creditHold,
  money,
  order,
  orderLine,
  orderSummary,
  stockProblem,
} from '../../../test/order-fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';

const READ = ['orders.read'];
const REP = ['orders.read', 'orders.create'];
const HISTORY = {
  items: [
    {
      at: '2026-12-15T09:30:00Z',
      from: null,
      to: 'DRAFT',
      actorType: 'USER',
      actorId: 'u1',
      actorLabel: 'Rahim Uddin',
      reason: null,
      holdReasons: [],
    },
    {
      at: '2026-12-15T09:32:10Z',
      from: 'DRAFT',
      to: 'ON_HOLD',
      actorType: 'SYSTEM',
      actorId: null,
      actorLabel: null,
      reason: 'Held for approval',
      holdReasons: ['CREDIT_LIMIT'],
    },
  ],
};

describe('Order list (FE-3.01)', () => {
  beforeEach(() => authSession.reset());

  it('shows a tab per status and asks the API for the chosen one', async () => {
    signInWith(READ);
    const requests: URL[] = [];
    server.use(
      http.get(api('/orders'), ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json(
          page([
            orderSummary(),
            orderSummary({
              id: 'ord-2',
              orderNo: null,
              status: 'DRAFT',
              retailer: { id: 'ret-2', code: 'RT-0002', name: 'Cash Mart' },
            }),
          ]),
        );
      }),
    );
    const { router } = await renderRoute('/orders');

    const table = await screen.findByRole('table', { name: 'Orders' });
    expect(await within(table).findByRole('link', { name: 'SO-000123' })).toBeInTheDocument();
    expect(within(table).getByRole('link', { name: 'Draft' })).toBeInTheDocument();
    expect(within(table).getByText('Cash Mart')).toBeInTheDocument();
    expect(requests[0]?.searchParams.get('sort')).toBe('-createdAt');
    expect(requests[0]?.searchParams.has('status')).toBe(false);

    await userEvent.click(screen.getByRole('tab', { name: 'On hold' }));

    await waitFor(() => expect(router.state.location.search).toContain('status=ON_HOLD'));
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('status')).toBe('ON_HOLD'));
    expect(requests.at(-1)?.searchParams.has('cursor')).toBe(false);
  });

  it('loads the next page with the cursor and shows hold reasons', async () => {
    signInWith(READ);
    const requests: URL[] = [];
    server.use(
      http.get(api('/orders'), ({ request }) => {
        const url = new URL(request.url);
        requests.push(url);
        return url.searchParams.get('cursor') === 'c2'
          ? HttpResponse.json(page([orderSummary({ id: 'ord-3', orderNo: 'SO-000124' })]))
          : HttpResponse.json(
              page([orderSummary({ status: 'ON_HOLD', holdReasons: [creditHold] })], 'c2'),
            );
      }),
    );
    await renderRoute('/orders');

    const table = await screen.findByRole('table', { name: 'Orders' });
    expect(await within(table).findByText('Credit limit')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await within(table).findByText('SO-000124')).toBeInTheDocument();
    expect(requests[1]?.searchParams.get('cursor')).toBe('c2');
  });

  it('saves a view on this device and applies it later', async () => {
    signInWith(READ);
    server.use(http.get(api('/orders'), () => HttpResponse.json(page([orderSummary()]))));
    const { router } = await renderRoute('/orders?status=ON_HOLD&holdReason=CREDIT_LIMIT');
    await screen.findByRole('table', { name: 'Orders' });

    await userEvent.click(screen.getByRole('button', { name: 'Save this view' }));
    const dialog = await screen.findByRole('dialog', { name: 'Save this view' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save view' }));
    expect(await within(dialog).findByText('This field is required.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('View name'), 'Credit holds');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save view' }));

    const storageKey = Object.keys(window.localStorage).find((key) =>
      key.startsWith('orders.views.v1:'),
    );
    const stored: unknown = JSON.parse(
      (storageKey ? window.localStorage.getItem(storageKey) : null) ?? '[]',
    );
    expect(stored).toEqual([
      expect.objectContaining({
        name: 'Credit holds',
        search: 'holdReason=CREDIT_LIMIT&status=ON_HOLD',
      }),
    ]);

    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(router.state.location.search).toBe(''));
    await userEvent.click(screen.getByRole('button', { name: 'Credit holds' }));
    await waitFor(() => expect(router.state.location.search).toContain('status=ON_HOLD'));
    expect(router.state.location.search).toContain('holdReason=CREDIT_LIMIT');

    await userEvent.click(screen.getByRole('button', { name: 'Delete view Credit holds' }));
    expect(screen.queryByRole('button', { name: 'Credit holds' })).not.toBeInTheDocument();
  });

  it('hides "New order" and the review link without the permissions', async () => {
    signInWith(READ);
    server.use(http.get(api('/orders'), () => HttpResponse.json(page([]))));
    await renderRoute('/orders');
    expect(await screen.findByText('No orders yet')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'New order' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Review queue' })).not.toBeInTheDocument();
  });

  it('needs orders.read', async () => {
    signInWith(['catalogue.read']);
    await renderRoute('/orders');
    expect(await screen.findByText("You don't have access to this page")).toBeInTheDocument();
  });
});

describe('Order detail (FE-3.01)', () => {
  beforeEach(() => authSession.reset());

  const serve = (data = order(), history = HISTORY) =>
    server.use(
      http.get(api('/orders/ord-1'), () => HttpResponse.json(data)),
      http.get(api('/orders/ord-1/history'), () => HttpResponse.json(history)),
    );

  it('shows lines, totals and the timeline', async () => {
    signInWith(READ);
    serve(
      order({
        status: 'ON_HOLD',
        holdReasons: [creditHold],
        allowedActions: [],
        lines: [
          orderLine(),
          orderLine({ id: 'line-2', productName: 'Free sample', isFree: true, quantity: 1 }),
        ],
      }),
    );
    await renderRoute('/orders/ord-1');

    expect(await screen.findByRole('heading', { name: 'SO-000123' })).toBeInTheDocument();
    const lines = await screen.findByRole('table', { name: 'Products' });
    expect(within(lines).getByText('Cola 250 ml')).toBeInTheDocument();
    expect(within(lines).getByText('Free')).toBeInTheDocument();
    expect(screen.getByText('Total')).toBeInTheDocument();
    const timeline = await screen.findByRole('list', { name: 'History' });
    expect(within(timeline).getByText('Held for approval')).toBeInTheDocument();
    expect(within(timeline).getByText(/Rahim Uddin/)).toBeInTheDocument();
    expect(within(timeline).getByText(/System/)).toBeInTheDocument();
    const hold = screen.getByRole('list', { name: 'Why this order is on hold' });
    expect(within(hold).getByText('Over the limit by')).toBeInTheDocument();
    expect(within(hold).getByText(/1,781\.44/, { selector: 'span' })).toBeInTheDocument();
  });

  it('shows only the buttons the API allows and the user may use', async () => {
    signInWith(READ);
    serve(order({ status: 'ON_HOLD', allowedActions: ['approve', 'reject', 'cancel', 'edit'] }));
    await renderRoute('/orders/ord-1');
    await screen.findByRole('heading', { name: 'SO-000123' });
    // The user holds orders.read only: every action is hidden.
    for (const name of ['Approve', 'Reject', 'Cancel order', 'Edit', 'Submit order']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });

  it('offers approve, reject and cancel to an approver, and submit only when allowed', async () => {
    signInWith(['orders.read', 'orders.approve', 'orders.create']);
    serve(order({ status: 'ON_HOLD', allowedActions: ['approve', 'reject', 'cancel'] }));
    await renderRoute('/orders/ord-1');
    expect(await screen.findByRole('button', { name: 'Approve' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel order' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Submit order' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  });

  it('needs a reason to cancel from ACCEPTED and sends If-Match', async () => {
    signInWith(['orders.read', 'orders.cancel.accepted']);
    serve(order({ status: 'ACCEPTED', allowedActions: ['cancel'], version: 3 }));
    const cancel = vi.fn(async ({ request }: { request: Request }) => {
      expect(request.headers.get('If-Match')).toBe('"3"');
      expect(await request.json()).toEqual({ reason: 'Retailer closed' });
      return HttpResponse.json(order({ status: 'CANCELLED', allowedActions: [] }));
    });
    server.use(http.post(api('/orders/ord-1/cancel'), cancel));
    await renderRoute('/orders/ord-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Cancel order' }));
    const dialog = await screen.findByRole('dialog', { name: 'Cancel SO-000123?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel order' }));
    expect(await within(dialog).findByText('This field is required.')).toBeInTheDocument();
    expect(cancel).not.toHaveBeenCalled();

    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Retailer closed');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel order' }));
    await waitFor(() => expect(cancel).toHaveBeenCalledTimes(1));
  });

  it('does not offer cancel from ACCEPTED without orders.cancel.accepted', async () => {
    signInWith(['orders.read', 'orders.create']);
    serve(order({ status: 'ACCEPTED', allowedActions: ['cancel'] }));
    await renderRoute('/orders/ord-1');
    await screen.findByRole('heading', { name: 'SO-000123' });
    expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument();
  });

  it('edits quantities with If-Match', async () => {
    signInWith(REP);
    serve(order({ status: 'ON_HOLD', allowedActions: ['edit'], version: 5, note: null }));
    const patch = vi.fn(async ({ request }: { request: Request }) => {
      expect(request.headers.get('If-Match')).toBe('"5"');
      expect(await request.json()).toEqual({
        lines: [{ productId: 'prod-1', unitId: 'unit-2', quantity: 4 }],
      });
      return HttpResponse.json(order({ version: 6 }));
    });
    server.use(http.patch(api('/orders/ord-1'), patch));
    await renderRoute('/orders/ord-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit SO-000123' });
    const quantity = within(dialog).getByLabelText('Cola 250 ml (CASE)');
    await userEvent.clear(quantity);
    await userEvent.type(quantity, '4');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
  });
});

describe('Submit and short stock (FE-3.03)', () => {
  beforeEach(() => authSession.reset());

  it('lists the short lines, reduces to available with If-Match and submits again', async () => {
    signInWith(REP);
    let current = order({
      status: 'DRAFT',
      orderNo: null,
      allowedActions: ['submit', 'edit', 'cancel'],
      version: 2,
    });
    const submitKeys: (string | null)[] = [];
    const submitMatch: (string | null)[] = [];
    let patchBody: unknown;
    let patchMatch: string | null = null;
    server.use(
      http.get(api('/orders/ord-1'), () => HttpResponse.json(current)),
      http.get(api('/orders/ord-1/history'), () => HttpResponse.json({ items: [] })),
      http.post(api('/orders/ord-1/submit'), ({ request }) => {
        submitKeys.push(request.headers.get('Idempotency-Key'));
        submitMatch.push(request.headers.get('If-Match'));
        if (submitKeys.length === 1) {
          return problem(
            422,
            'STOCK_INSUFFICIENT',
            stockProblem([
              { index: 0, productId: 'prod-1', requestedBase: 264, availableBase: 200 },
            ]),
          );
        }
        current = order({
          ...current,
          status: 'ACCEPTED',
          orderNo: 'SO-000200',
          allowedActions: ['cancel'],
          version: 4,
          warnings: [
            {
              code: 'FREE_GOODS_REDUCED',
              detail: 'Free goods reduced.',
              pointer: '/lines/1',
              data: { requestedBase: 12, allocatedBase: 5 },
            },
          ],
        });
        return HttpResponse.json(current);
      }),
      http.patch(api('/orders/ord-1'), async ({ request }) => {
        patchBody = await request.json();
        patchMatch = request.headers.get('If-Match');
        current = order({
          ...current,
          version: 3,
          lines: [orderLine({ quantity: 8, quantityBase: 192 })],
        });
        return HttpResponse.json(current);
      }),
    );
    await renderRoute('/orders/ord-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Submit order' }));
    const panel = await screen.findByRole('alert');
    expect(within(panel).getByText('Not enough stock')).toBeInTheDocument();
    expect(within(panel).getByText('Cola 250 ml')).toBeInTheDocument();
    expect(within(panel).getByText('Ordered 11 CASE, available 8 CASE')).toBeInTheDocument();
    expect(submitMatch[0]).toBe('"2"');

    await userEvent.click(within(panel).getByRole('button', { name: 'Reduce to available' }));
    await waitFor(() =>
      expect(patchBody).toEqual({
        lines: [{ productId: 'prod-1', unitId: 'unit-2', quantity: 8 }],
      }),
    );
    expect(patchMatch).toBe('"2"');

    await userEvent.click(await screen.findByRole('button', { name: 'Submit again' }));
    expect(
      await screen.findByText(/A free item was reduced to the stock available: 12 wanted, 5 given/),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'SO-000200' })).toBeInTheDocument(),
    );
    expect(submitMatch[1]).toBe('"3"');
    // A refusal is a definite answer: the retry is a new request with a new key.
    expect(submitKeys[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(submitKeys[1]).not.toBe(submitKeys[0]);
    expect(screen.queryByText('Not enough stock')).not.toBeInTheDocument();
  });

  it('retries with the same Idempotency-Key while the outcome is uncertain', async () => {
    signInWith(REP);
    const keys: (string | null)[] = [];
    server.use(
      http.get(api('/orders/ord-1'), () =>
        HttpResponse.json(order({ status: 'DRAFT', allowedActions: ['submit'], version: 2 })),
      ),
      http.get(api('/orders/ord-1/history'), () => HttpResponse.json({ items: [] })),
      http.post(api('/orders/ord-1/submit'), ({ request }) => {
        keys.push(request.headers.get('Idempotency-Key'));
        return keys.length < 3
          ? problem(503, 'SERVICE_UNAVAILABLE')
          : HttpResponse.json(order({ status: 'ACCEPTED' }));
      }),
    );
    await renderRoute('/orders/ord-1');

    const submit = await screen.findByRole('button', { name: 'Submit order' });
    await userEvent.click(submit);
    await waitFor(() => expect(keys).toHaveLength(1));
    await userEvent.click(await screen.findByRole('button', { name: 'Submit order' }));
    await waitFor(() => expect(keys).toHaveLength(2));
    await userEvent.click(await screen.findByRole('button', { name: 'Submit order' }));
    await waitFor(() => expect(keys).toHaveLength(3));

    expect(new Set(keys).size).toBe(1);
  });

  it('shows a held order as "on hold" after submit', async () => {
    signInWith(REP);
    let current = order({ status: 'DRAFT', allowedActions: ['submit'] });
    server.use(
      http.get(api('/orders/ord-1'), () => HttpResponse.json(current)),
      http.get(api('/orders/ord-1/history'), () => HttpResponse.json({ items: [] })),
      http.post(api('/orders/ord-1/submit'), () => {
        current = order({
          status: 'ON_HOLD',
          holdReasons: [creditHold],
          allowedActions: ['edit', 'cancel'],
        });
        return HttpResponse.json(current);
      }),
    );
    await renderRoute('/orders/ord-1');
    await userEvent.click(await screen.findByRole('button', { name: 'Submit order' }));
    expect(await screen.findByText(/It is on hold until someone approves it/)).toBeInTheDocument();
    expect(
      await screen.findByRole('list', { name: 'Why this order is on hold' }),
    ).toBeInTheDocument();
  });

  it('keeps the money in minor units from the API', () => {
    expect(money(125000)).toEqual({ amountMinor: 125000, currency: 'BDT' });
  });
});
