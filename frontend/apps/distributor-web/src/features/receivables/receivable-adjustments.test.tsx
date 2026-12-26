import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { adjustment } from '../../../test/control-fixtures';
import { page, retailer, signInWith } from '../../../test/fixtures';
import { money } from '../../../test/order-fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';

const READ = ['receivables.read', 'retailers.read'];
const APPROVER = [...READ, 'receivables.adjust.approve'];

const retailerHandlers = () => [
  http.get(api('/retailers'), () => HttpResponse.json(page([retailer()]))),
  http.get(api('/retailers/:id'), () => HttpResponse.json(retailer())),
];

describe('Receivable adjustments list (FE-7.01)', () => {
  beforeEach(() => authSession.reset());

  it('shows the signed change, what it means, the status and the self approved flag', async () => {
    signInWith(READ);
    server.use(
      ...retailerHandlers(),
      http.get(api('/receivables/adjustments'), () =>
        HttpResponse.json(
          page([
            adjustment(),
            adjustment({
              id: 'adj-2',
              amount: money(120000),
              reason: 'Missed delivery charge',
              status: 'APPROVED',
              selfApproved: true,
              decidedBy: { id: 'user-1', name: 'Rahim Uddin' },
              decidedAt: '2026-12-21T12:00:00Z',
            }),
          ]),
        ),
      ),
    );
    await renderRoute('/receivables/adjustments');
    const table = await screen.findByRole('table', { name: 'Balance adjustments' });
    const rows = within(table).getAllByRole('row');
    const first = within(rows[1]!);
    expect(first.getByText(/500\.00/)).toHaveTextContent('500.00');
    expect(first.getByText('Retailer owes less')).toBeInTheDocument();
    expect(first.getByText('Waiting for approval')).toBeInTheDocument();
    expect(first.queryByText('Self approved')).not.toBeInTheDocument();
    const second = within(rows[2]!);
    expect(second.getByText(/\+/)).toBeInTheDocument();
    expect(second.getByText('Retailer owes more')).toBeInTheDocument();
    expect(second.getByText('Self approved')).toBeInTheDocument();
    expect(second.getByText('Rahim Uddin')).toBeInTheDocument();
  });

  it('puts the status filter in the URL and refetches', async () => {
    signInWith(READ);
    const requests: URL[] = [];
    server.use(
      ...retailerHandlers(),
      http.get(api('/receivables/adjustments'), ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json(page([adjustment()]));
      }),
    );
    const { router } = await renderRoute('/receivables/adjustments');
    await screen.findByText('Goodwill credit for a damaged crate');
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'Approved');
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('status')).toBe('APPROVED'));
    expect(router.state.location.search).toContain('status=APPROVED');
  });

  it('shows empty, error and permission-denied states', async () => {
    signInWith(READ);
    let calls = 0;
    server.use(
      ...retailerHandlers(),
      http.get(api('/receivables/adjustments'), () => {
        calls += 1;
        return calls === 1 ? problem(500, 'INTERNAL_ERROR') : HttpResponse.json(page([]));
      }),
    );
    await renderRoute('/receivables/adjustments');
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('No adjustment requests yet')).toBeInTheDocument();
  });

  it('needs receivables.read', async () => {
    signInWith(['orders.read']);
    await renderRoute('/receivables/adjustments');
    expect(await screen.findByText("You don't have access to this page")).toBeInTheDocument();
  });

  it('hides the request button and the row actions without the permissions', async () => {
    signInWith(READ);
    server.use(
      ...retailerHandlers(),
      http.get(api('/receivables/adjustments'), () => HttpResponse.json(page([adjustment()]))),
    );
    await renderRoute('/receivables/adjustments');
    await screen.findByText('Goodwill credit for a damaged crate');
    expect(screen.queryByRole('button', { name: 'Request adjustment' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Actions for/ })).not.toBeInTheDocument();
  });
});

describe('Request an adjustment (FE-7.01)', () => {
  beforeEach(() => authSession.reset());

  const open = async () => {
    signInWith([...READ, 'receivables.adjust']);
    server.use(
      ...retailerHandlers(),
      http.get(api('/receivables/adjustments'), () => HttpResponse.json(page([]))),
    );
    await renderRoute('/receivables/adjustments');
    await userEvent.click(await screen.findByRole('button', { name: 'Request adjustment' }));
    const dialog = await screen.findByRole('dialog', { name: 'Request a balance adjustment' });
    await within(dialog).findByRole('option', { name: /Rahman General Store/ });
    await userEvent.selectOptions(within(dialog).getByLabelText('Retailer'), 'ret-1');
    return dialog;
  };

  it('explains plus and minus, previews the effect and sends a negative amount for a decrease', async () => {
    let body: unknown;
    let key: string | null = null;
    server.use(
      http.post(api('/receivables/adjustments'), async ({ request }) => {
        body = await request.json();
        key = request.headers.get('Idempotency-Key');
        return HttpResponse.json(adjustment(), { status: 201 });
      }),
    );
    const dialog = await open();
    expect(
      within(dialog).getByText(/Plus \(\+\) raises what the retailer owes/),
    ).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Amount'), '500');
    expect(
      within(dialog).getByText('The balance will go up by BDT 500.00: the retailer will owe more.'),
    ).toBeInTheDocument();
    await userEvent.selectOptions(
      within(dialog).getByLabelText('Effect on the balance'),
      'Decrease (-): the retailer owes less',
    );
    expect(
      within(dialog).getByText(
        'The balance will go down by BDT 500.00: the retailer will owe less.',
      ),
    ).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Goodwill credit');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send request' }));

    await waitFor(() => expect(body).toBeDefined());
    expect(body).toEqual({
      retailerId: 'ret-1',
      amount: { amountMinor: -50000, currency: 'BDT' },
      reason: 'Goodwill credit',
    });
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    expect(await screen.findByText(/Adjustment requested/)).toBeInTheDocument();
  });

  it('sends a positive amount for an increase', async () => {
    let body: { amount: { amountMinor: number } } | undefined;
    server.use(
      http.post(api('/receivables/adjustments'), async ({ request }) => {
        body = (await request.json()) as typeof body;
        return HttpResponse.json(adjustment(), { status: 201 });
      }),
    );
    const dialog = await open();
    await userEvent.type(within(dialog).getByLabelText('Amount'), '12.34');
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Missed charge');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send request' }));
    await waitFor(() => expect(body?.amount.amountMinor).toBe(1234));
  });

  it('checks the form before sending', async () => {
    let posted = false;
    server.use(
      http.post(api('/receivables/adjustments'), () => {
        posted = true;
        return problem(500, 'INTERNAL_ERROR');
      }),
    );
    const dialog = await open();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send request' }));
    expect(
      await within(dialog).findByText('Enter an amount, for example 1250.50.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Enter at least 3 characters.')).toBeInTheDocument();
    expect(posted).toBe(false);
  });
});

describe('Approve and reject adjustments (FE-7.01)', () => {
  beforeEach(() => authSession.reset());

  const setup = (extra: ReturnType<typeof http.post>[] = []) => {
    signInWith(APPROVER);
    server.use(
      ...retailerHandlers(),
      http.get(api('/receivables/adjustments'), () => HttpResponse.json(page([adjustment()]))),
      ...extra,
    );
  };
  const openDecision = async (name: 'Approve' | 'Reject') => {
    await renderRoute('/receivables/adjustments');
    await userEvent.click(await screen.findByRole('button', { name: /Actions for/ }));
    await userEvent.click(await screen.findByRole('menuitem', { name }));
    return screen.findByRole('dialog', {
      name: name === 'Approve' ? 'Approve adjustment' : 'Reject adjustment',
    });
  };

  it('approves a pending request', async () => {
    let key: string | null = null;
    setup([
      http.post(api('/receivables/adjustments/adj-1/approve'), ({ request }) => {
        key = request.headers.get('Idempotency-Key');
        return HttpResponse.json(adjustment({ status: 'APPROVED' }));
      }),
    ]);
    const dialog = await openDecision('Approve');
    expect(within(dialog).getByText(/500\.00/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('Adjustment approved and posted.')).toBeInTheDocument();
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('keeps the dialog open with the wording of RECEIVABLE_ADJUSTMENT_SELF_APPROVAL (422)', async () => {
    setup([
      http.post(api('/receivables/adjustments/adj-1/approve'), () =>
        problem(422, 'RECEIVABLE_ADJUSTMENT_SELF_APPROVAL'),
      ),
    ]);
    const dialog = await openDecision('Approve');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'You requested this adjustment, so another approver must decide it.',
    );
    expect(within(dialog).getByRole('button', { name: 'Approve' })).toBeInTheDocument();
  });

  it('handles RECEIVABLE_ADJUSTMENT_INVALID_TRANSITION (409): refreshes and offers only Close', async () => {
    setup([
      http.post(api('/receivables/adjustments/adj-1/approve'), () =>
        problem(409, 'RECEIVABLE_ADJUSTMENT_INVALID_TRANSITION'),
      ),
    ]);
    const dialog = await openDecision('Approve');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'This adjustment is no longer pending.',
    );
    expect(within(dialog).queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });

  it('rejects with a reason', async () => {
    let body: unknown;
    setup([
      http.post(api('/receivables/adjustments/adj-1/reject'), async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(adjustment({ status: 'REJECTED' }));
      }),
    ]);
    const dialog = await openDecision('Reject');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    expect(await within(dialog).findByText('Enter at least 3 characters.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'No evidence');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(body).toEqual({ reason: 'No evidence' }));
    expect(await screen.findByText('Adjustment rejected.')).toBeInTheDocument();
  });
});
