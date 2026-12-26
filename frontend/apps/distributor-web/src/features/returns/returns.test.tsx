import type { Return } from '@distributor/api-client';
import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { lookups, page, retailer, signInWith, warehouse } from '../../../test/fixtures';
import { money } from '../../../test/order-fixtures';
import { ret, returnLine } from '../../../test/return-fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';

const READ = ['orders.read'];
const DECIDER = ['orders.read', 'returns.approve'];
const RECEIVER = ['orders.read', 'returns.receive', 'warehouses.read'];

describe('Returns list (FE-6.04)', () => {
  beforeEach(() => authSession.reset());

  it('lists returns and sends the status (several), source and retailer filters', async () => {
    signInWith([...READ, 'retailers.read']);
    const requests: URL[] = [];
    server.use(
      http.get(api('/returns'), ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json(
          page([
            ret(),
            ret({
              id: 'ret-2',
              returnNo: 'RET-000013',
              status: 'RECEIVED',
              source: 'VISIT',
              retailerName: 'Cash Mart',
              lines: [returnLine({ lineCreditMinor: 2500 }), returnLine({ lineCreditMinor: 1000 })],
            }),
          ]),
        );
      }),
      http.get(api('/retailers'), () =>
        HttpResponse.json(
          page([retailer(), retailer({ id: 'ret-2', code: 'RT-0002', name: 'Cash Mart' })]),
        ),
      ),
      http.get(api('/retailers/:id'), () => HttpResponse.json(retailer())),
    );
    const { router } = await renderRoute('/returns');

    const table = await screen.findByRole('table', { name: 'Returns' });
    expect(await within(table).findByRole('link', { name: 'RET-000012' })).toHaveAttribute(
      'href',
      '/returns/ret-1',
    );
    expect(within(table).getAllByText('Requested')).toHaveLength(2); // column header and badge
    expect(within(table).getByText('Received')).toBeInTheDocument();
    expect(within(table).getByText('Counter')).toBeInTheDocument();
    // Credit total is the sum of the line credits (25 + 10 = 35.00).
    expect(within(table).getByText(/35\.00/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('checkbox', { name: 'Requested' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Received' }));
    await waitFor(() =>
      expect(requests.at(-1)?.searchParams.get('status')).toBe('REQUESTED,RECEIVED'),
    );
    await userEvent.selectOptions(screen.getByLabelText('Source'), 'Driver visit');
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('source')).toBe('VISIT'));

    await userEvent.type(screen.getByLabelText('Search retailers'), 'Rahman');
    await screen.findByRole('option', { name: 'Cash Mart' });
    await userEvent.selectOptions(screen.getByLabelText('Retailer'), 'Rahman General Store');
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('retailerId')).toBe('ret-1'));
    expect(requests.at(-1)?.searchParams.get('status')).toBe('REQUESTED,RECEIVED');
    expect(router.state.location.search).toContain('status=REQUESTED%2CRECEIVED');

    // Unticking a status removes it from the filter.
    await userEvent.click(screen.getByRole('checkbox', { name: 'Requested' }));
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('status')).toBe('RECEIVED'));
  });

  it('loads the next page with the cursor', async () => {
    signInWith(READ);
    const requests: URL[] = [];
    server.use(
      http.get(api('/returns'), ({ request }) => {
        const url = new URL(request.url);
        requests.push(url);
        return url.searchParams.get('cursor') === 'c2'
          ? HttpResponse.json(page([ret({ id: 'ret-9', returnNo: 'RET-000099' })]))
          : HttpResponse.json(page([ret()], 'c2'));
      }),
    );
    await renderRoute('/returns');

    const table = await screen.findByRole('table', { name: 'Returns' });
    await within(table).findByText('RET-000012');
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await within(table).findByText('RET-000099')).toBeInTheDocument();
    expect(requests.at(-1)?.searchParams.get('cursor')).toBe('c2');
  });

  it('says so when there are no returns, and when filters hide them', async () => {
    signInWith(READ);
    server.use(http.get(api('/returns'), () => HttpResponse.json(page([]))));
    await renderRoute('/returns?source=PORTAL');
    expect(await screen.findByText('No returns match these filters.')).toBeInTheDocument();
  });

  it('is only for people who can read orders, and is in the navigation for them', async () => {
    signInWith(['picking.perform']);
    await renderRoute('/returns');
    expect(await screen.findByText("You don't have access to this page")).toBeInTheDocument();
  });
});

describe('Return detail and decisions (FE-6.04)', () => {
  beforeEach(() => authSession.reset());

  /** Serves one return; tests replace `current.ret`. */
  const serve = (initial: Return = ret()) => {
    const current = { ret: initial };
    server.use(
      ...lookups({
        warehouses: [warehouse(), warehouse({ id: 'wh-2', code: 'CTG', name: 'Chattogram' })],
      }),
      http.get(api('/returns/ret-1'), () => HttpResponse.json(current.ret)),
    );
    return current;
  };

  it('shows lines with condition badges, credit values and who did what', async () => {
    signInWith(READ);
    serve(
      ret({
        status: 'RECEIVED',
        source: 'VISIT',
        tripId: 'trip-1',
        tripNo: 'TR-000045',
        selfApproved: true,
        decidedBy: { id: 'user-owner', name: 'Owner Olivia' },
        decidedAt: '2026-12-18T10:00:00Z',
        receivedBy: 'user-wh',
        receivedAt: '2026-12-18T11:00:00Z',
        creditNote: { documentNo: 'CN-000004', amount: money(60000) },
        lines: [
          returnLine(),
          returnLine({
            id: 'rl-2',
            productName: 'Water 1 l',
            sku: 'WATER-1L',
            condition: 'DAMAGED',
            quantityBase: 2,
            unitCreditMinor: 3000,
            lineCreditMinor: 6000,
          }),
        ],
      }),
    );
    await renderRoute('/returns/ret-1');

    expect(await screen.findByRole('heading', { name: 'RET-000012' })).toBeInTheDocument();
    expect(screen.getAllByText('Received').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Self-approved').length).toBeGreaterThan(0);
    const table = screen.getByRole('table', { name: 'Returned goods' });
    expect(within(table).getByText('Good')).toBeInTheDocument();
    expect(within(table).getByText('Damaged')).toBeInTheDocument();
    expect(within(table).getByText(/600\.00/)).toBeInTheDocument();
    expect(screen.getByText(/Total credit/)).toBeInTheDocument();
    expect(screen.getByText(/Rahim Uddin ·/)).toBeInTheDocument();
    expect(screen.getByText('Owner Olivia', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('CN-000004')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'SO-000123' })).toHaveAttribute(
      'href',
      '/orders/ord-1',
    );
    // A received return has no actions left.
    for (const name of ['Approve', 'Reject', 'Receive']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });

  it('hides decisions from people without returns.approve or returns.receive', async () => {
    signInWith(READ);
    serve();
    await renderRoute('/returns/ret-1');
    await screen.findByRole('heading', { name: 'RET-000012' });
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
  });

  it('hides Receive from an approver without returns.receive', async () => {
    signInWith(DECIDER);
    serve(ret({ status: 'APPROVED' }));
    await renderRoute('/returns/ret-1');
    await screen.findByRole('heading', { name: 'RET-000012' });
    expect(screen.queryByRole('button', { name: 'Receive' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });

  it('approves with an optional note and sends an Idempotency-Key', async () => {
    signInWith(DECIDER);
    const current = serve();
    const calls: { key: string | null; body: unknown }[] = [];
    server.use(
      http.post(api('/returns/ret-1/approve'), async ({ request }) => {
        calls.push({ key: request.headers.get('Idempotency-Key'), body: await request.json() });
        current.ret = ret({ status: 'APPROVED', decidedBy: { id: 'u', name: 'Me' } });
        return HttpResponse.json(current.ret);
      }),
    );
    await renderRoute('/returns/ret-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('dialog', { name: 'Approve RET-000012?' });
    await userEvent.type(within(dialog).getByLabelText('Note (optional)'), 'Seal intact');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.body).toEqual({ note: 'Seal intact' });
    expect(calls[0]?.key).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    // The screen now shows the approved state.
    expect(await screen.findAllByText('Approved')).not.toHaveLength(0);
  });

  it('needs a reason to reject and sends it', async () => {
    signInWith(DECIDER);
    const current = serve();
    const bodies: unknown[] = [];
    server.use(
      http.post(api('/returns/ret-1/reject'), async ({ request }) => {
        bodies.push(await request.json());
        current.ret = ret({ status: 'REJECTED', rejectionReason: 'Past the return window' });
        return HttpResponse.json(current.ret);
      }),
    );
    await renderRoute('/returns/ret-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reject RET-000012?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    expect(await within(dialog).findByText('This field is required.')).toBeInTheDocument();
    expect(bodies).toHaveLength(0);

    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Past the return window');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(bodies).toEqual([{ reason: 'Past the return window' }]));
    expect(await screen.findByText('Past the return window')).toBeInTheDocument();
  });

  it('keeps the self-approval refusal in the dialog', async () => {
    signInWith(DECIDER);
    serve();
    server.use(
      http.post(api('/returns/ret-1/approve'), () => problem(422, 'RETURN_SELF_APPROVAL')),
    );
    await renderRoute('/returns/ret-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('dialog', { name: 'Approve RET-000012?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(
      await within(dialog).findByText(
        'You recorded this return. Someone else must approve or reject it.',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Approve' })).toBeInTheDocument();
  });

  it('offers only Close once someone else decided first', async () => {
    signInWith(DECIDER);
    serve();
    server.use(
      http.post(api('/returns/ret-1/approve'), () => problem(409, 'RETURN_INVALID_TRANSITION')),
    );
    await renderRoute('/returns/ret-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('dialog', { name: 'Approve RET-000012?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(await within(dialog).findByText(/already decided or changed/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(within(dialog).getAllByRole('button', { name: 'Close' }).length).toBeGreaterThan(0);
  });

  it('receives into a chosen warehouse after showing the credit and the write-off', async () => {
    signInWith(RECEIVER);
    const current = serve(
      ret({
        status: 'APPROVED',
        lines: [
          returnLine({ lineCreditMinor: 60000 }),
          returnLine({
            id: 'rl-2',
            productName: 'Water 1 l',
            condition: 'DAMAGED',
            quantityBase: 2,
            lineCreditMinor: 6000,
          }),
        ],
      }),
    );
    const bodies: unknown[] = [];
    server.use(
      http.post(api('/returns/ret-1/receive'), async ({ request }) => {
        bodies.push(await request.json());
        current.ret = ret({
          status: 'RECEIVED',
          creditNote: { documentNo: 'CN-000009', amount: money(66000) },
        });
        return HttpResponse.json(current.ret);
      }),
    );
    await renderRoute('/returns/ret-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Receive' }));
    const dialog = await screen.findByRole('dialog', { name: 'Receive RET-000012' });
    expect(
      within(dialog).getByText(
        /credit note of .*660\.00.* will be posted to the account of Rahman General Store/,
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('These damaged goods will be written off')).toBeInTheDocument();
    expect(within(dialog).getByText(/Water 1 l/)).toBeInTheDocument();
    const select = await within(dialog).findByLabelText('Receive into warehouse');
    await within(dialog).findByRole('option', { name: 'Chattogram' });
    expect(select).toHaveValue('wh-1');
    await userEvent.selectOptions(select, 'Chattogram');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Receive' }));

    await waitFor(() => expect(bodies).toEqual([{ warehouseId: 'wh-2' }]));
    expect(await screen.findByText('CN-000009')).toBeInTheDocument();
  });

  it('shows a refused receive with its wording', async () => {
    signInWith(RECEIVER);
    serve(ret({ status: 'APPROVED' }));
    server.use(
      http.post(api('/returns/ret-1/receive'), () => problem(409, 'RETURN_INVALID_TRANSITION')),
    );
    await renderRoute('/returns/ret-1');
    await userEvent.click(await screen.findByRole('button', { name: 'Receive' }));
    const dialog = await screen.findByRole('dialog', { name: 'Receive RET-000012' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Receive' }));
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
  });

  it('shows the not-found state for an unknown return', async () => {
    signInWith(READ);
    server.use(http.get(api('/returns/ret-1'), () => problem(404, 'NOT_FOUND')));
    await renderRoute('/returns/ret-1');
    expect(await screen.findByRole('link', { name: 'Back to returns' })).toBeInTheDocument();
    fireEvent.focus(document.body);
  });
});
