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

const APPROVER = ['orders.read', 'orders.approve'];
const held = (overrides = {}) =>
  orderSummary({
    status: 'ON_HOLD',
    holdReasons: [
      creditHold,
      {
        reason: 'DISCOUNT_CAP',
        detail: 'Manual discount is above the cap.',
        data: { manualDiscountBps: 800, manualDiscountCapBps: 500 },
      },
      {
        reason: 'POSSIBLE_DUPLICATE',
        detail: 'Same products as an order 4 minutes ago.',
        data: { duplicateOfOrderId: '0193e0d2-0000-7000-8000-000000000001' },
      },
    ],
    allowedActions: ['approve', 'reject', 'cancel', 'edit'],
    version: 3,
    ...overrides,
  });

describe('Review queue (FE-3.04)', () => {
  beforeEach(() => authSession.reset());

  it('lists ON_HOLD orders with every hold reason and its numbers', async () => {
    signInWith(APPROVER);
    const requests: URL[] = [];
    server.use(
      http.get(api('/orders'), ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json(page([held()]));
      }),
    );
    await renderRoute('/orders/review');

    const queue = await screen.findByRole('list', { name: 'Order review' });
    expect(requests[0]?.searchParams.get('status')).toBe('ON_HOLD');
    const reasons = within(queue).getByRole('list', { name: 'Why this order is on hold' });
    // The reason badge and the credit limit figure share the words.
    expect(within(reasons).getAllByText('Credit limit')).toHaveLength(2);
    expect(within(reasons).getByText('Over the limit by')).toBeInTheDocument();
    expect(within(reasons).getByText('Discount cap')).toBeInTheDocument();
    expect(within(reasons).getByText('Manual discount')).toBeInTheDocument();
    expect(within(reasons).getByText('8%')).toBeInTheDocument();
    expect(within(reasons).getByText('5%')).toBeInTheDocument();
    expect(within(reasons).getByText('Possible duplicate')).toBeInTheDocument();
    expect(within(reasons).getByRole('link', { name: '0193e0d2' })).toHaveAttribute(
      'href',
      '/orders/0193e0d2-0000-7000-8000-000000000001',
    );
  });

  it('filters by hold reason', async () => {
    signInWith(APPROVER);
    const requests: URL[] = [];
    server.use(
      http.get(api('/orders'), ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json(page([held()]));
      }),
    );
    await renderRoute('/orders/review');
    await screen.findByRole('list', { name: 'Order review' });

    await userEvent.selectOptions(screen.getByLabelText('Hold reason'), 'Possible duplicate');

    await waitFor(() =>
      expect(requests.at(-1)?.searchParams.get('holdReason')).toBe('POSSIBLE_DUPLICATE'),
    );
  });

  it('approves with a note and sends If-Match', async () => {
    signInWith(APPROVER);
    let approved = false;
    const approve = vi.fn(async ({ request }: { request: Request }) => {
      expect(request.headers.get('If-Match')).toBe('"3"');
      expect(await request.json()).toEqual({ note: 'Pays on Thursday' });
      approved = true;
      return HttpResponse.json(order({ status: 'ACCEPTED' }));
    });
    server.use(
      http.get(api('/orders'), () => HttpResponse.json(page(approved ? [] : [held()]))),
      http.post(api('/orders/ord-1/approve'), approve),
    );
    await renderRoute('/orders/review');

    await userEvent.click(await screen.findByRole('button', { name: 'Approve SO-000123' }));
    const dialog = await screen.findByRole('dialog', { name: 'Approve SO-000123?' });
    await userEvent.type(within(dialog).getByLabelText('Note (optional)'), 'Pays on Thursday');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    await waitFor(() => expect(approve).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Nothing to review')).toBeInTheDocument();
  });

  it('needs a reason to reject', async () => {
    signInWith(APPROVER);
    const reject = vi.fn(async ({ request }: { request: Request }) => {
      expect(await request.json()).toEqual({ reason: 'Duplicate order' });
      return HttpResponse.json(order({ status: 'REJECTED' }));
    });
    server.use(
      http.get(api('/orders'), () => HttpResponse.json(page([held()]))),
      http.post(api('/orders/ord-1/reject'), reject),
    );
    await renderRoute('/orders/review');

    await userEvent.click(await screen.findByRole('button', { name: 'Reject SO-000123' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reject SO-000123?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    expect(await within(dialog).findByText('This field is required.')).toBeInTheDocument();
    expect(reject).not.toHaveBeenCalled();

    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Duplicate order');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(reject).toHaveBeenCalledTimes(1));
  });

  it('explains ORDER_SELF_APPROVAL inside the dialog', async () => {
    signInWith(APPROVER);
    server.use(
      http.get(api('/orders'), () => HttpResponse.json(page([held()]))),
      http.post(api('/orders/ord-1/approve'), () => problem(422, 'ORDER_SELF_APPROVAL')),
    );
    await renderRoute('/orders/review');

    await userEvent.click(await screen.findByRole('button', { name: 'Approve SO-000123' }));
    const dialog = await screen.findByRole('dialog', { name: 'Approve SO-000123?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    expect(
      await within(dialog).findByText('You created this order, so someone else must approve it.'),
    ).toBeInTheDocument();
  });

  it('shows the short lines when approving runs into STOCK_INSUFFICIENT, reduces and approves again', async () => {
    signInWith([...APPROVER, 'orders.create']);
    let current = order({
      status: 'ON_HOLD',
      version: 3,
      allowedActions: ['approve', 'reject', 'cancel', 'edit'],
      lines: [orderLine({ quantity: 11, quantityBase: 264 })],
    });
    let approveCalls = 0;
    let patchBody: unknown;
    server.use(
      http.get(api('/orders'), () => HttpResponse.json(page([held()]))),
      http.get(api('/orders/ord-1'), () => HttpResponse.json(current)),
      http.patch(api('/orders/ord-1'), async ({ request }) => {
        patchBody = await request.json();
        expect(request.headers.get('If-Match')).toBe('"3"');
        current = order({
          ...current,
          version: 4,
          lines: [orderLine({ quantity: 8, quantityBase: 192 })],
        });
        return HttpResponse.json(current);
      }),
      http.post(api('/orders/ord-1/approve'), () => {
        approveCalls += 1;
        return approveCalls === 1
          ? problem(
              422,
              'STOCK_INSUFFICIENT',
              stockProblem([
                { index: 0, productId: 'prod-1', requestedBase: 264, availableBase: 200 },
              ]),
            )
          : HttpResponse.json(order({ status: 'ACCEPTED' }));
      }),
    );
    await renderRoute('/orders/review');

    await userEvent.click(await screen.findByRole('button', { name: 'Approve SO-000123' }));
    const dialog = await screen.findByRole('dialog', { name: 'Approve SO-000123?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    const panel = await screen.findByRole('alert');
    expect(within(panel).getByText('Not enough stock')).toBeInTheDocument();
    expect(await within(panel).findByText('Ordered 11 CASE, available 8 CASE')).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole('button', { name: 'Reduce to available' }));
    await waitFor(() =>
      expect(patchBody).toEqual({
        lines: [{ productId: 'prod-1', unitId: 'unit-2', quantity: 8 }],
      }),
    );

    await userEvent.click(await screen.findByRole('button', { name: 'Approve again' }));
    const again = await screen.findByRole('dialog', { name: 'Approve SO-000123?' });
    await userEvent.click(within(again).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(approveCalls).toBe(2));
  });

  it('does not offer "Reduce to available" to an approver who may not edit', async () => {
    signInWith(APPROVER);
    server.use(
      http.get(api('/orders'), () => HttpResponse.json(page([held()]))),
      http.get(api('/orders/ord-1'), () =>
        HttpResponse.json(
          order({ status: 'ON_HOLD', allowedActions: ['approve', 'reject', 'edit'] }),
        ),
      ),
      http.post(api('/orders/ord-1/approve'), () =>
        problem(
          422,
          'STOCK_INSUFFICIENT',
          stockProblem([{ index: 0, productId: 'prod-1', requestedBase: 264, availableBase: 200 }]),
        ),
      ),
    );
    await renderRoute('/orders/review');
    await userEvent.click(await screen.findByRole('button', { name: 'Approve SO-000123' }));
    const dialog = await screen.findByRole('dialog', { name: 'Approve SO-000123?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    const panel = await screen.findByRole('alert');
    expect(await within(panel).findByText('Cola 250 ml')).toBeInTheDocument();
    expect(
      within(panel).queryByRole('button', { name: 'Reduce to available' }),
    ).not.toBeInTheDocument();
  });

  it('hides actions the API does not allow for an order', async () => {
    signInWith(APPROVER);
    server.use(
      http.get(api('/orders'), () =>
        HttpResponse.json(page([held({ allowedActions: ['cancel'], total: money(1000) })])),
      ),
    );
    await renderRoute('/orders/review');
    await screen.findByRole('list', { name: 'Order review' });
    expect(screen.queryByRole('button', { name: /^Approve/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Reject/ })).not.toBeInTheDocument();
  });

  it('needs orders.approve', async () => {
    signInWith(['orders.read']);
    await renderRoute('/orders/review');
    expect(await screen.findByText("You don't have access to this page")).toBeInTheDocument();
  });
});
