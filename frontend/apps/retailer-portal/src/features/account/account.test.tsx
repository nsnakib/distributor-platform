import { authSession } from '@distributor/api-client';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { renderRoute } from '../../../test/render';
import { api, get, heading, json, problem, send, use, waitForCalls } from '../../../test/helpers';
import {
  accountFixture,
  bdt,
  invoiceFixture,
  orderSummary,
  page,
  paymentFixture,
  signIn,
} from '../../../test/fixtures';

const hidden = () => http.get(api('/portal/account'), () => problem(404, 'NOT_FOUND'));

const statement = (overrides = {}) => ({
  retailerId: 'r1',
  retailerName: 'Rahman General Store',
  from: '2026-11-22',
  to: '2026-12-22',
  opening: bdt(10000),
  closing: bdt(125000),
  entries: [
    {
      entryId: 'e1',
      effectiveDate: '2026-12-18',
      createdAt: '2026-12-18T10:00:00Z',
      type: 'INVOICE',
      documentNo: 'INV-000201',
      reason: null,
      amount: bdt(60000),
      runningBalance: bdt(125000),
    },
    {
      entryId: 'e2',
      effectiveDate: '2026-12-19',
      createdAt: '2026-12-19T10:00:00Z',
      type: 'ADJUSTMENT',
      documentNo: null,
      reason: 'Goodwill',
      amount: bdt(-5000),
      runningBalance: bdt(120000),
    },
  ],
  ...overrides,
});

describe('Account and balance', () => {
  it('shows the shop, who is signed in and what is owed with the credit limit', async () => {
    signIn();
    use(get('/portal/account', accountFixture()));
    await renderRoute('/account');
    expect(await screen.findByText('Rahman General Store')).toBeInTheDocument();
    expect(await screen.findByTestId('balance')).toHaveTextContent('You owe BDT 1,250.00');
    expect(screen.getByText('BDT 5,000.00')).toBeInTheDocument();
    expect(screen.getByText('BDT 3,750.00')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See the statement' })).toHaveAttribute(
      'href',
      '/account/statement',
    );
    expect(screen.getByRole('link', { name: 'Invoices' })).toBeInTheDocument();
  });

  it('shows credit in the retailer favour', async () => {
    signIn();
    use(get('/portal/account', accountFixture({ balance: bdt(-3000) })));
    await renderRoute('/account');
    expect(await screen.findByTestId('balance')).toHaveTextContent(
      'Credit in your favour: BDT 30.00',
    );
  });

  it('shows "nothing owed" when the balance is zero', async () => {
    signIn();
    use(
      get(
        '/portal/account',
        accountFixture({ balance: bdt(0), creditLimit: null, availableCredit: null }),
      ),
    );
    await renderRoute('/account');
    expect(await screen.findByTestId('balance')).toHaveTextContent('Nothing owed');
  });

  it('shows no balance, no zero and no invoices link when the distributor hides balances (404)', async () => {
    signIn();
    use(hidden());
    await renderRoute('/account');
    expect(await heading('Account')).toBeInTheDocument();
    await screen.findByText('Rahman General Store');
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    expect(screen.queryByTestId('balance')).toBeNull();
    expect(screen.queryByText(/BDT 0\.00/)).toBeNull();
    expect(screen.queryByRole('link', { name: 'Invoices' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'See the statement' })).toBeNull();
    expect(screen.getByRole('link', { name: 'My payments' })).toBeInTheDocument();
  });

  it('signs out and returns to the login screen', async () => {
    signIn();
    use(
      get('/portal/account', accountFixture()),
      http.post(api('/auth/logout'), () => new HttpResponse(null, { status: 204 })),
    );
    const view = await renderRoute('/account');
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(view.location().pathname).toBe('/login'));
    expect(authSession.getSnapshot().status).toBe('anonymous');
  });
});

describe('Statement', () => {
  it('shows opening and closing balance and each entry with its running balance', async () => {
    signIn();
    use(get('/portal/account/statement', statement()));
    await renderRoute('/account/statement');
    expect(await screen.findByText('INV-000201')).toBeInTheDocument();
    expect(screen.getByText('Balance at the start')).toBeInTheDocument();
    expect(screen.getByText('BDT 100.00')).toBeInTheDocument();
    expect(screen.getByText('Invoice')).toBeInTheDocument();
    expect(screen.getByText('Adjustment')).toBeInTheDocument();
    expect(screen.getByText('Goodwill')).toBeInTheDocument();
    expect(screen.getByText('Balance BDT 1,200.00')).toBeInTheDocument();
  });

  it('keeps the date range in the URL and sends it to the API', async () => {
    signIn();
    const spy = vi.fn<(params: URLSearchParams, request: Request) => void>();
    use(get('/portal/account/statement', statement(), spy));
    const view = await renderRoute('/account/statement');
    await screen.findByText('INV-000201');
    fireDate(screen.getByLabelText('From'), '2026-12-01');
    await waitFor(() => expect(view.location().search).toContain('from=2026-12-01'));
    await waitFor(() =>
      expect(spy.mock.calls.some(([p]) => p.get('from') === '2026-12-01')).toBe(true),
    );
  });

  it('refuses a start date after the end date without calling the API', async () => {
    signIn();
    const spy = vi.fn();
    use(get('/portal/account/statement', statement(), spy));
    await renderRoute('/account/statement?from=2026-12-20&to=2026-12-01');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The start date must not be after the end date.',
    );
    expect(spy).not.toHaveBeenCalled();
  });

  it('shows an empty range and the hidden state', async () => {
    signIn();
    use(get('/portal/account/statement', statement({ entries: [] })));
    await renderRoute('/account/statement');
    expect(await screen.findByText('No entries in these dates.')).toBeInTheDocument();
  });

  it('shows nothing when balances are hidden for the shop', async () => {
    signIn();
    use(http.get(api('/portal/account/statement'), () => problem(404, 'NOT_FOUND')));
    await renderRoute('/account/statement');
    expect(await screen.findByText('This is not available for your shop.')).toBeInTheDocument();
  });
});

describe('Payments', () => {
  it('lists payments and what each is waiting for', async () => {
    signIn();
    use(
      get(
        '/portal/payments',
        page([
          paymentFixture(),
          paymentFixture({ id: 'p2', paymentNo: 'PAY-2', status: 'VERIFIED', reference: 'TRX-2' }),
        ]),
      ),
    );
    await renderRoute('/payments');
    expect(await screen.findByText('Being checked')).toBeInTheDocument();
    expect(screen.getByText('Confirmed')).toBeInTheDocument();
    expect(screen.getByText(/TRX-778899/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'I paid' })).toHaveAttribute('href', '/payments/new');
  });

  it('tells the retailer why a payment was not accepted', async () => {
    signIn();
    use(
      get(
        '/portal/payments',
        page([
          paymentFixture({
            status: 'REJECTED',
            rejectionReason: 'The reference was not found at the bank',
          }),
        ]),
      ),
    );
    await renderRoute('/payments');
    expect(await screen.findByText('Not accepted')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Your distributor did not accept this: The reference was not found at the bank',
      ),
    ).toBeInTheDocument();
  });

  it('shows an empty state', async () => {
    signIn();
    use(get('/portal/payments', page([])));
    await renderRoute('/payments');
    expect(await screen.findByText('No payments sent yet')).toBeInTheDocument();
  });

  it('validates the amount, reference and date before sending anything', async () => {
    signIn();
    const post = vi.fn();
    use(send('post', '/portal/payments', () => json(paymentFixture()), post));
    await renderRoute('/payments/new');
    await userEvent.click(await screen.findByRole('button', { name: 'Send to distributor' }));
    expect(await screen.findByText('Enter an amount greater than zero.')).toBeInTheDocument();
    expect(screen.getByText('Enter the transaction reference.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('rejects a date in the future', async () => {
    signIn();
    const post = vi.fn();
    use(send('post', '/portal/payments', () => json(paymentFixture()), post));
    await renderRoute('/payments/new');
    await userEvent.type(await screen.findByLabelText('Amount paid'), '500');
    await userEvent.type(screen.getByLabelText('Transaction reference'), 'TRX-1');
    fireDate(screen.getByLabelText('Date paid'), '2099-01-01');
    await userEvent.click(screen.getByRole('button', { name: 'Send to distributor' }));
    expect(await screen.findByText('Choose a date that is today or earlier.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('sends the payment in minor units with an Idempotency-Key and returns to the list', async () => {
    signIn();
    const post = vi.fn();
    use(
      send('post', '/portal/payments', () => json(paymentFixture(), 201), post),
      get('/portal/payments', page([paymentFixture()])),
    );
    const view = await renderRoute('/payments/new');
    await userEvent.type(await screen.findByLabelText('Amount paid'), '500.50');
    await userEvent.type(screen.getByLabelText('Transaction reference'), ' TRX-778899 ');
    await userEvent.click(screen.getByRole('button', { name: 'Send to distributor' }));
    await waitForCalls(post);
    const [body, request] = post.mock.calls[0] as [Record<string, unknown>, Request];
    expect(body).toMatchObject({
      amount: { amountMinor: 50050, currency: 'BDT' },
      method: 'BANK_TRANSFER',
      reference: 'TRX-778899',
    });
    expect(request.headers.get('Idempotency-Key')).toBeTruthy();
    await waitFor(() => expect(view.location().pathname).toBe('/payments'));
  });

  it('only offers bank transfer and mobile wallet', async () => {
    signIn();
    await renderRoute('/payments/new');
    const select = await screen.findByLabelText('How did you pay?');
    expect(Array.from(select.querySelectorAll('option')).map((o) => o.value)).toEqual([
      'BANK_TRANSFER',
      'MOBILE_WALLET',
    ]);
  });

  it('shows the duplicate-reference error on the reference field', async () => {
    signIn();
    use(
      send('post', '/portal/payments', () =>
        problem(409, 'CONFLICT_DUPLICATE', {
          errors: [{ code: 'DUPLICATE', pointer: '/reference' }],
        }),
      ),
    );
    await renderRoute('/payments/new');
    await userEvent.type(await screen.findByLabelText('Amount paid'), '500');
    await userEvent.type(screen.getByLabelText('Transaction reference'), 'TRX-778899');
    await userEvent.click(screen.getByRole('button', { name: 'Send to distributor' }));
    const error = await screen.findByText(/This reference was already sent/);
    expect(error).toBeInTheDocument();
    expect(screen.getByLabelText('Transaction reference')).toHaveAttribute('aria-invalid', 'true');
  });

  it('cannot send while offline', async () => {
    signIn();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await renderRoute('/payments/new');
    expect(await screen.findByRole('button', { name: 'Send to distributor' })).toBeDisabled();
  });
});

describe('Home', () => {
  it('shows recent orders and the balance only when the API returns it', async () => {
    signIn();
    use(
      get('/portal/orders', page([orderSummary()])),
      get('/portal/account', accountFixture()),
      get('/portal/invoices', page([invoiceFixture()])),
    );
    await renderRoute('/');
    expect(await screen.findByText('SO-000101')).toBeInTheDocument();
    expect(await screen.findByText(/You owe BDT 1,250.00/)).toBeInTheDocument();
  });

  it('shows no balance on the home screen when hidden', async () => {
    signIn();
    use(get('/portal/orders', page([orderSummary()])), hidden());
    await renderRoute('/');
    expect(await screen.findByText('SO-000101')).toBeInTheDocument();
    expect(screen.queryByText(/You owe/)).toBeNull();
    expect(screen.queryByText(/BDT 0\.00/)).toBeNull();
  });
});

function fireDate(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
}
