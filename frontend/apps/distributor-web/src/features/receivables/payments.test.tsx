import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { fieldCollection, payment } from '../../../test/control-fixtures';
import { page, retailer, signInWith } from '../../../test/fixtures';
import { money } from '../../../test/order-fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';

const READ = ['receivables.read', 'retailers.read'];

const retailerHandlers = () => [
  http.get(api('/retailers'), () => HttpResponse.json(page([retailer()]))),
  http.get(api('/retailers/:id'), () => HttpResponse.json(retailer())),
];

describe('Payments list (FE-7.01)', () => {
  beforeEach(() => authSession.reset());

  it('lists payments with retailer names, formats and puts filters in the URL', async () => {
    signInWith(READ);
    const requests: URL[] = [];
    server.use(
      ...retailerHandlers(),
      http.get(api('/payments'), ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json(
          page([
            payment({ reference: 'TRX-9' }),
            fieldCollection({ id: 'pay-3', paymentNo: 'PAY-000003' }),
          ]),
        );
      }),
    );
    const { router } = await renderRoute('/payments');

    const table = await screen.findByRole('table', { name: 'Payments' });
    expect(
      await within(table).findAllByRole('link', { name: 'Rahman General Store' }),
    ).toHaveLength(2);
    expect(within(table).getByText(/1,500\.00/)).toBeInTheDocument();
    expect(within(table).getByText('TRX-9')).toBeInTheDocument();
    expect(within(table).getByText('Verified')).toBeInTheDocument();
    expect(within(table).getByText('Waiting for verification')).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Status'), 'Waiting for verification');
    await userEvent.selectOptions(screen.getByLabelText('Method'), 'Cheque');
    await userEvent.selectOptions(screen.getByLabelText('Source'), 'Field collection');
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('source')).toBe('FIELD'));
    expect(requests.at(-1)?.searchParams.get('status')).toBe('PENDING_VERIFICATION');
    expect(requests.at(-1)?.searchParams.get('method')).toBe('CHEQUE');
    expect(router.state.location.search).toContain('method=CHEQUE');
  });

  it('shows the empty state, and an error with retry', async () => {
    signInWith(READ);
    let calls = 0;
    server.use(
      ...retailerHandlers(),
      http.get(api('/payments'), () => {
        calls += 1;
        return calls === 1 ? problem(500, 'INTERNAL_ERROR') : HttpResponse.json(page([]));
      }),
    );
    await renderRoute('/payments');
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('No payments yet')).toBeInTheDocument();
  });

  it('needs receivables.read', async () => {
    signInWith(['orders.read']);
    await renderRoute('/payments');
    expect(await screen.findByText("You don't have access to this page")).toBeInTheDocument();
  });

  it('hides Record payment and the verification list without their permissions', async () => {
    signInWith(READ);
    server.use(
      ...retailerHandlers(),
      http.get(api('/payments'), () => HttpResponse.json(page([]))),
    );
    await renderRoute('/payments');
    await screen.findByText('No payments yet');
    expect(screen.queryByRole('button', { name: 'Record payment' })).not.toBeInTheDocument();
    expect(screen.queryByText('Field collections to verify')).not.toBeInTheDocument();
  });
});

describe('Record payment (FE-7.01)', () => {
  beforeEach(() => authSession.reset());

  const open = async () => {
    signInWith([...READ, 'payments.record']);
    await renderRoute('/payments');
    await userEvent.click(await screen.findByRole('button', { name: 'Record payment' }));
    return screen.findByRole('dialog', { name: 'Record a payment' });
  };

  it('sends minor units in the tenant currency with a required idempotency key and shows the new balance', async () => {
    let body: unknown;
    let key: string | null = null;
    server.use(
      ...retailerHandlers(),
      http.get(api('/payments'), () => HttpResponse.json(page([]))),
      http.post(api('/payments'), async ({ request }) => {
        body = await request.json();
        key = request.headers.get('Idempotency-Key');
        return HttpResponse.json(
          { ...payment({ paymentNo: 'PAY-000009' }), balanceAfter: money(2450000) },
          { status: 201 },
        );
      }),
    );
    const dialog = await open();
    await within(dialog).findByRole('option', { name: /Rahman General Store/ });
    await userEvent.selectOptions(within(dialog).getByLabelText('Retailer'), 'ret-1');
    await userEvent.type(within(dialog).getByLabelText('Amount'), '1,250.50');
    await userEvent.selectOptions(within(dialog).getByLabelText('Method'), 'Cheque');
    await userEvent.type(within(dialog).getByLabelText('Reference'), 'CHQ-77');
    fireEvent.change(within(dialog).getByLabelText('Paid on'), { target: { value: '2026-12-20' } });
    await userEvent.type(within(dialog).getByLabelText('Note (optional)'), 'Paid at the counter');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record payment' }));

    await waitFor(() => expect(body).toBeDefined());
    expect(body).toEqual({
      retailerId: 'ret-1',
      amount: { amountMinor: 125050, currency: 'BDT' },
      method: 'CHEQUE',
      reference: 'CHQ-77',
      paidOn: '2026-12-20',
      note: 'Paid at the counter',
    });
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    expect(await screen.findByText(/PAY-000009 recorded/)).toBeInTheDocument();
    expect(screen.getByText(/24,500\.00/)).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Record a payment' })).not.toBeInTheDocument(),
    );
  });

  it('checks the form before sending anything', async () => {
    let posted = false;
    server.use(
      ...retailerHandlers(),
      http.get(api('/payments'), () => HttpResponse.json(page([]))),
      http.post(api('/payments'), () => {
        posted = true;
        return problem(500, 'INTERNAL_ERROR');
      }),
    );
    const dialog = await open();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record payment' }));
    expect(await within(dialog).findByText('Choose a retailer.')).toBeInTheDocument();
    expect(within(dialog).getByText('Enter an amount, for example 1250.50.')).toBeInTheDocument();

    await userEvent.type(within(dialog).getByLabelText('Amount'), '0');
    expect(
      await within(dialog).findByText('The amount must be greater than zero.'),
    ).toBeInTheDocument();
    expect(posted).toBe(false);
  });

  it('shows an API refusal inside the dialog and keeps the entered values', async () => {
    server.use(
      ...retailerHandlers(),
      http.get(api('/payments'), () => HttpResponse.json(page([]))),
      http.post(api('/payments'), () => problem(422, 'PAYMENT_AMOUNT_INVALID')),
    );
    const dialog = await open();
    await within(dialog).findByRole('option', { name: /Rahman General Store/ });
    await userEvent.selectOptions(within(dialog).getByLabelText('Retailer'), 'ret-1');
    await userEvent.type(within(dialog).getByLabelText('Amount'), '10');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record payment' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'The payment amount is not valid',
    );
    expect(within(dialog).getByLabelText('Amount')).toHaveValue('10');
  });

  it('reuses the idempotency key after a server error and uses a new one after a refusal', async () => {
    const keys: (string | null)[] = [];
    let calls = 0;
    server.use(
      ...retailerHandlers(),
      http.get(api('/payments'), () => HttpResponse.json(page([]))),
      http.post(api('/payments'), ({ request }) => {
        keys.push(request.headers.get('Idempotency-Key'));
        calls += 1;
        if (calls === 1) return problem(500, 'INTERNAL_ERROR');
        return problem(422, 'PAYMENT_AMOUNT_INVALID');
      }),
    );
    const dialog = await open();
    await within(dialog).findByRole('option', { name: /Rahman General Store/ });
    await userEvent.selectOptions(within(dialog).getByLabelText('Retailer'), 'ret-1');
    await userEvent.type(within(dialog).getByLabelText('Amount'), '10');
    const submit = within(dialog).getByRole('button', { name: 'Record payment' });
    await userEvent.click(submit);
    await within(dialog).findByRole('alert');
    await userEvent.click(submit);
    await waitFor(() => expect(keys).toHaveLength(2));
    expect(keys[1]).toBe(keys[0]);
    await userEvent.click(submit);
    await waitFor(() => expect(keys).toHaveLength(3));
    expect(keys[2]).not.toBe(keys[1]);
  });
});

describe('Verify and reject field collections (FE-7.01)', () => {
  beforeEach(() => authSession.reset());
  const VERIFIER = [...READ, 'payments.verify'];

  const listPending = (items = [fieldCollection()]) =>
    http.get(api('/payments'), ({ request }) => {
      const url = new URL(request.url);
      const pending = url.searchParams.get('status') === 'PENDING_VERIFICATION';
      return HttpResponse.json(page(pending ? items : []));
    });

  it('lists the pending field collections and verifies one with a corrected amount', async () => {
    signInWith(VERIFIER);
    let verified = false;
    let body: unknown;
    let key: string | null = null;
    server.use(
      ...retailerHandlers(),
      http.get(api('/payments'), ({ request }) => {
        const pending = new URL(request.url).searchParams.get('status') === 'PENDING_VERIFICATION';
        return HttpResponse.json(page(pending && !verified ? [fieldCollection()] : []));
      }),
      http.post(api('/payments/pay-2/verify'), async ({ request }) => {
        body = await request.json();
        key = request.headers.get('Idempotency-Key');
        verified = true;
        return HttpResponse.json(fieldCollection({ status: 'VERIFIED' }));
      }),
    );
    await renderRoute('/payments');
    const list = await screen.findByRole('list', { name: 'Field collections to verify' });
    expect(await within(list).findByText(/PAY-000002/)).toBeInTheDocument();
    expect(within(list).getByText(/2,500\.00/)).toBeInTheDocument();

    await userEvent.click(within(list).getByRole('button', { name: 'Verify PAY-000002' }));
    const dialog = await screen.findByRole('dialog', { name: 'Verify payment PAY-000002' });
    await userEvent.type(within(dialog).getByLabelText('Corrected amount (optional)'), '2400.50');
    await userEvent.type(within(dialog).getByLabelText('Note (optional)'), 'Short by 99.50');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Verify' }));

    await waitFor(() => expect(body).toBeDefined());
    expect(body).toEqual({
      amount: { amountMinor: 240050, currency: 'BDT' },
      note: 'Short by 99.50',
    });
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    expect(await screen.findByText('Payment PAY-000002 verified.')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByText('Nothing is waiting for verification.')).toBeInTheDocument(),
    );
  });

  it('verifies without a body when the amount is right', async () => {
    signInWith(VERIFIER);
    let body: unknown = 'unset';
    server.use(
      ...retailerHandlers(),
      listPending(),
      http.post(api('/payments/pay-2/verify'), async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(fieldCollection({ status: 'VERIFIED' }));
      }),
    );
    await renderRoute('/payments');
    await userEvent.click(await screen.findByRole('button', { name: 'Verify PAY-000002' }));
    const dialog = await screen.findByRole('dialog', { name: 'Verify payment PAY-000002' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Verify' }));
    await waitFor(() => expect(body).toEqual({}));
  });

  it('refuses a verifier who collected the money, in words', async () => {
    signInWith(VERIFIER);
    server.use(
      ...retailerHandlers(),
      listPending(),
      http.post(api('/payments/pay-2/verify'), () =>
        problem(403, 'PERMISSION_DENIED', { detail: 'You cannot verify a payment you collected.' }),
      ),
    );
    await renderRoute('/payments');
    await userEvent.click(await screen.findByRole('button', { name: 'Verify PAY-000002' }));
    const dialog = await screen.findByRole('dialog', { name: 'Verify payment PAY-000002' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Verify' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'You collected or submitted this payment yourself, so someone else must verify it.',
    );
    expect(within(dialog).getByRole('button', { name: 'Verify' })).toBeInTheDocument();
  });

  it('refuses a verifier who collected the money when the API names the rule', async () => {
    signInWith(VERIFIER);
    server.use(
      ...retailerHandlers(),
      listPending(),
      http.post(api('/payments/pay-2/verify'), () =>
        problem(422, 'PAYMENT_SELF_VERIFICATION', {
          detail: 'You cannot verify a payment you collected.',
        }),
      ),
    );
    await renderRoute('/payments');
    await userEvent.click(await screen.findByRole('button', { name: 'Verify PAY-000002' }));
    const dialog = await screen.findByRole('dialog', { name: 'Verify payment PAY-000002' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Verify' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'You collected or submitted this payment yourself, so someone else must verify it.',
    );
    expect(within(dialog).getByRole('button', { name: 'Verify' })).toBeInTheDocument();
  });

  it('handles PAYMENT_INVALID_TRANSITION: says so, refreshes and offers only Close', async () => {
    signInWith(VERIFIER);
    server.use(
      ...retailerHandlers(),
      listPending(),
      http.post(api('/payments/pay-2/verify'), () =>
        problem(409, 'PAYMENT_INVALID_TRANSITION', { data: { currentStatus: 'VERIFIED' } }),
      ),
    );
    await renderRoute('/payments');
    await userEvent.click(await screen.findByRole('button', { name: 'Verify PAY-000002' }));
    const dialog = await screen.findByRole('dialog', { name: 'Verify payment PAY-000002' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Verify' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'This payment is no longer waiting for verification.',
    );
    expect(within(dialog).queryByRole('button', { name: 'Verify' })).not.toBeInTheDocument();
    expect(within(dialog).getAllByRole('button', { name: 'Close' }).length).toBeGreaterThan(0);
  });

  it('rejects with a reason of at least three characters', async () => {
    signInWith(VERIFIER);
    let body: unknown;
    server.use(
      ...retailerHandlers(),
      listPending(),
      http.post(api('/payments/pay-2/reject'), async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(fieldCollection({ status: 'REJECTED' }));
      }),
    );
    await renderRoute('/payments');
    await userEvent.click(await screen.findByRole('button', { name: 'Reject PAY-000002' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reject payment PAY-000002' });
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'no');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    expect(await within(dialog).findByText('Enter at least 3 characters.')).toBeInTheDocument();
    expect(body).toBeUndefined();

    await userEvent.type(within(dialog).getByLabelText('Reason'), 'te cheque bounced');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(body).toEqual({ reason: 'note cheque bounced' }));
    expect(await screen.findByText('Payment PAY-000002 rejected.')).toBeInTheDocument();
  });

  it('offers Verify and Reject on pending rows of the table too', async () => {
    signInWith(VERIFIER);
    server.use(
      ...retailerHandlers(),
      http.get(api('/payments'), () => HttpResponse.json(page([fieldCollection()]))),
    );
    await renderRoute('/payments?status=PENDING_VERIFICATION');
    await userEvent.click(await screen.findByRole('button', { name: 'Actions for PAY-000002' }));
    expect(await screen.findByRole('menuitem', { name: 'Reject' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Verify' }));
    expect(
      await screen.findByRole('dialog', { name: 'Verify payment PAY-000002' }),
    ).toBeInTheDocument();
  });

  it('shows no actions for payments that were already decided', async () => {
    signInWith(VERIFIER);
    server.use(
      ...retailerHandlers(),
      http.get(api('/payments'), ({ request }) =>
        HttpResponse.json(
          page(
            new URL(request.url).searchParams.get('source') === 'FIELD'
              ? []
              : [payment({ status: 'VERIFIED' })],
          ),
        ),
      ),
    );
    await renderRoute('/payments');
    await screen.findByText('PAY-000001');
    expect(
      screen.queryByRole('button', { name: 'Actions for PAY-000001' }),
    ).not.toBeInTheDocument();
  });
});
