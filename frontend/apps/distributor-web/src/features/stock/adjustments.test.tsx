import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lookups, page, signInWith } from '../../../test/fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';
import { adjustment, ME_ID, productHandlers } from '../../../test/stock-fixtures';

const READ = ['stock.read', 'catalogue.read', 'warehouses.read'];
const APPROVER = [...READ, 'stock.adjust.approve'];

const openActions = async (name: string, item: string) => {
  await userEvent.click(await screen.findByRole('button', { name: `Actions for ${name}` }));
  await userEvent.click(await screen.findByRole('menuitem', { name: item }));
};

describe('Adjustment approval queue (FE-4.02)', () => {
  beforeEach(() => authSession.reset());

  it('lists requests with who asked, why and the state', async () => {
    signInWith(READ);
    const requests: URL[] = [];
    server.use(
      ...lookups(),
      ...productHandlers(),
      http.get(api('/stock/adjustments'), ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json(
          page([
            adjustment(),
            adjustment({
              id: 'adj-2',
              direction: 'IN',
              quantityBase: 3,
              reason: 'CYCLE_COUNT',
              note: null,
              systemQty: 10,
              countedQty: 13,
              status: 'APPROVED',
              selfApproved: true,
              requestedBy: ME_ID,
              decidedBy: ME_ID,
              decidedAt: '2026-12-12T10:00:00Z',
            }),
          ]),
        );
      }),
    );
    await renderRoute('/stock/adjustments?status=PENDING');

    const table = await screen.findByRole('table', { name: 'Stock adjustments' });
    expect(await within(table).findByText('Pallet dropped')).toBeInTheDocument();
    expect(within(table).getByText('Waiting for approval')).toBeInTheDocument();
    expect(within(table).getByText('Approved')).toBeInTheDocument();
    expect(within(table).getByText('Self-approved')).toBeInTheDocument();
    expect(within(table).getByText('Count: system 10, counted 13')).toBeInTheDocument();
    expect(within(table).getByText('-12')).toBeInTheDocument();
    expect(within(table).getByText('+3')).toBeInTheDocument();
    expect(requests[0]?.searchParams.get('status')).toBe('PENDING');
    // Not an approver, not a requester: no actions at all.
    expect(screen.queryByRole('button', { name: /Actions for/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Request adjustment' })).not.toBeInTheDocument();
  });

  it('approves a pending request and refreshes the list', async () => {
    signInWith(APPROVER);
    let decided = false;
    const approvals: { key: string | null; id: string }[] = [];
    server.use(
      ...lookups(),
      ...productHandlers(),
      http.get(api('/stock/adjustments'), () =>
        HttpResponse.json(page([adjustment({ status: decided ? 'APPROVED' : 'PENDING' })])),
      ),
      http.post(api('/stock/adjustments/:id/approve'), ({ request, params }) => {
        approvals.push({ key: request.headers.get('Idempotency-Key'), id: String(params.id) });
        decided = true;
        return HttpResponse.json(adjustment({ status: 'APPROVED' }));
      }),
    );
    await renderRoute('/stock/adjustments');

    await openActions('Damaged', 'Approve');
    const dialog = await screen.findByRole('dialog', { name: 'Approve this adjustment?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    expect(await screen.findByText('Adjustment approved.')).toBeInTheDocument();
    expect(approvals).toHaveLength(1);
    expect(approvals[0]?.id).toBe('adj-1');
    expect(approvals[0]?.key).toMatch(/^[0-9a-f-]{36}$/);
    const table = screen.getByRole('table', { name: 'Stock adjustments' });
    expect(await within(table).findByText('Approved')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('keeps the dialog open and says why when you approve your own request', async () => {
    signInWith(APPROVER);
    server.use(
      ...lookups(),
      ...productHandlers(),
      http.get(api('/stock/adjustments'), () =>
        HttpResponse.json(page([adjustment({ requestedBy: ME_ID })])),
      ),
      http.post(api('/stock/adjustments/:id/approve'), () =>
        problem(422, 'ADJUSTMENT_SELF_APPROVAL'),
      ),
    );
    await renderRoute('/stock/adjustments');

    await openActions('Damaged', 'Approve');
    const dialog = await screen.findByRole('dialog', { name: 'Approve this adjustment?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    expect(
      await within(dialog).findByText("You can't approve your own request. Ask another approver."),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Approve' })).toBeInTheDocument();
  });

  it('shows the latest state when someone else decided first', async () => {
    signInWith(APPROVER);
    let lists = 0;
    server.use(
      ...lookups(),
      ...productHandlers(),
      http.get(api('/stock/adjustments'), () => {
        lists += 1;
        return HttpResponse.json(
          page([
            adjustment({
              status: lists > 1 ? 'REJECTED' : 'PENDING',
              decidedBy: OTHER_DECIDER,
              decidedAt: '2026-12-12T10:00:00Z',
            }),
          ]),
        );
      }),
      http.post(api('/stock/adjustments/:id/approve'), () =>
        problem(409, 'ADJUSTMENT_INVALID_TRANSITION'),
      ),
    );
    await renderRoute('/stock/adjustments');

    await openActions('Damaged', 'Approve');
    const dialog = await screen.findByRole('dialog', { name: 'Approve this adjustment?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    expect(await within(dialog).findByText(/already decided by someone else/)).toBeInTheDocument();
    // The confirm button is gone; only Close is left, and the list behind it was refreshed.
    expect(within(dialog).queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    // The modal hides the page from the accessibility tree; the table is still there.
    const table = screen.getByRole('table', { name: 'Stock adjustments', hidden: true });
    expect(await within(table).findByText('Rejected')).toBeInTheDocument();
    await userEvent.click(within(dialog).getAllByRole('button', { name: 'Close' }).at(-1)!);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('explains that reserved stock cannot be removed', async () => {
    signInWith(APPROVER);
    server.use(
      ...lookups(),
      ...productHandlers(),
      http.get(api('/stock/adjustments'), () => HttpResponse.json(page([adjustment()]))),
      http.post(api('/stock/adjustments/:id/approve'), () =>
        problem(422, 'STOCK_INSUFFICIENT', {
          errors: [
            { pointer: '/quantityBase', code: 'STOCK_INSUFFICIENT', data: { availableBase: 5 } },
          ],
        }),
      ),
    );
    await renderRoute('/stock/adjustments');

    await openActions('Damaged', 'Approve');
    const dialog = await screen.findByRole('dialog', { name: 'Approve this adjustment?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    expect(
      await within(dialog).findByText(
        /not enough free stock for this change\. Only 5 can be removed/,
      ),
    ).toBeInTheDocument();
  });

  it('rejects with a reason', async () => {
    signInWith(APPROVER);
    const bodies: unknown[] = [];
    server.use(
      ...lookups(),
      ...productHandlers(),
      http.get(api('/stock/adjustments'), () => HttpResponse.json(page([adjustment()]))),
      http.post(api('/stock/adjustments/:id/reject'), async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json(adjustment({ status: 'REJECTED' }));
      }),
    );
    await renderRoute('/stock/adjustments');

    await openActions('Damaged', 'Reject');
    const dialog = await screen.findByRole('dialog', { name: 'Reject this adjustment?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    expect(await within(dialog).findByText('This field is required.')).toBeInTheDocument();
    expect(bodies).toHaveLength(0);

    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Photo shows no damage');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));

    expect(await screen.findByText('Adjustment rejected.')).toBeInTheDocument();
    expect(bodies).toEqual([{ reason: 'Photo shows no damage' }]);
  });

  it('requests an adjustment as one signed quantity in base units', async () => {
    signInWith([...READ, 'stock.adjust.request']);
    const calls: { body: unknown; key: string | null }[] = [];
    server.use(
      ...lookups(),
      ...productHandlers(),
      http.get(api('/stock/adjustments'), () => HttpResponse.json(page([]))),
      http.post(api('/stock/adjustments'), async ({ request }) => {
        calls.push({ body: await request.json(), key: request.headers.get('Idempotency-Key') });
        return HttpResponse.json(adjustment({ requestedBy: ME_ID }), { status: 201 });
      }),
    );
    const { router } = await renderRoute(
      '/stock/adjustments?new=1&adjustProductId=prod-1&adjustWarehouseId=wh-1',
    );

    const sheet = await screen.findByRole('dialog', { name: 'Request a stock adjustment' });
    expect(await within(sheet).findByText('Cola 250 ml')).toBeInTheDocument();
    await userEvent.type(within(sheet).getByLabelText('Quantity'), '1');
    await userEvent.selectOptions(await within(sheet).findByLabelText('Unit'), 'CASE (24 PCS)');
    expect(await within(sheet).findByText('= 24 PCS')).toBeInTheDocument();

    // The note is required: nothing is sent without it.
    await userEvent.click(within(sheet).getByRole('button', { name: 'Send request' }));
    expect(await within(sheet).findByText('This field is required.')).toBeInTheDocument();
    expect(calls).toHaveLength(0);

    await userEvent.type(within(sheet).getByLabelText('Note'), 'Pallet dropped in aisle 3');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Send request' }));

    expect(await screen.findByText('Request sent for approval.')).toBeInTheDocument();
    expect(calls[0]?.body).toEqual({
      warehouseId: 'wh-1',
      productId: 'prod-1',
      quantityBase: -24,
      reason: 'DAMAGED',
      note: 'Pallet dropped in aisle 3',
    });
    expect(calls[0]?.key).toMatch(/^[0-9a-f-]{36}$/);
    await waitFor(() => expect(router.state.location.search).toBe(''));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('sends a positive quantity when stock is added', async () => {
    signInWith([...READ, 'stock.adjust.request']);
    const bodies: unknown[] = [];
    server.use(
      ...lookups(),
      ...productHandlers(),
      http.get(api('/stock/adjustments'), () => HttpResponse.json(page([]))),
      http.post(api('/stock/adjustments'), async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json(adjustment(), { status: 201 });
      }),
    );
    await renderRoute('/stock/adjustments?new=1&adjustProductId=prod-1&adjustWarehouseId=wh-1');

    const sheet = await screen.findByRole('dialog', { name: 'Request a stock adjustment' });
    await within(sheet).findByText('Cola 250 ml');
    await userEvent.selectOptions(within(sheet).getByLabelText('What happened'), 'Add stock');
    await userEvent.selectOptions(within(sheet).getByLabelText('Reason'), 'Found');
    await userEvent.type(within(sheet).getByLabelText('Quantity'), '7');
    await userEvent.type(within(sheet).getByLabelText('Note'), 'Found behind pallet');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Send request' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ quantityBase: 7, reason: 'FOUND' });
  });

  it('shows a refused request inside the form', async () => {
    signInWith([...READ, 'stock.adjust.request']);
    const post = vi.fn(() => problem(422, 'STOCK_INSUFFICIENT'));
    server.use(
      ...lookups(),
      ...productHandlers(),
      http.get(api('/stock/adjustments'), () => HttpResponse.json(page([]))),
      http.post(api('/stock/adjustments'), post),
    );
    await renderRoute('/stock/adjustments?new=1&adjustProductId=prod-1&adjustWarehouseId=wh-1');

    const sheet = await screen.findByRole('dialog', { name: 'Request a stock adjustment' });
    await within(sheet).findByText('Cola 250 ml');
    await userEvent.type(within(sheet).getByLabelText('Quantity'), '500');
    await userEvent.type(within(sheet).getByLabelText('Note'), 'Lost in transit');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Send request' }));

    expect(await within(sheet).findByText(/not enough free stock/)).toBeInTheDocument();
  });
});

const OTHER_DECIDER = '0193e0a2-7c41-7d1e-9f5a-1b2c3d4e5f62';
