import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { importJob, lookups, page, signInWith } from '../../../test/fixtures';
import { balance, entry, money } from '../../../test/order-fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';

const READ = ['receivables.read', 'routes.read'];

describe('Receivables balances (FE-3.05)', () => {
  beforeEach(() => authSession.reset());

  it('lists what retailers owe, formatted by locale, and flags those over their limit', async () => {
    signInWith(READ);
    server.use(
      ...lookups(),
      http.get(api('/receivables/balances'), () =>
        HttpResponse.json(
          page([
            balance(),
            balance({
              retailerId: 'ret-2',
              retailerCode: 'RT-0002',
              retailerName: 'Cash Mart',
              balance: money(5200000),
              availableCredit: money(-200000),
              creditLimit: money(5000000),
              lastPaymentAt: null,
            }),
            balance({
              retailerId: 'ret-3',
              retailerCode: 'RT-0003',
              retailerName: 'Open Account Ltd',
              creditLimit: null,
              availableCredit: null,
            }),
          ]),
        ),
      ),
    );
    await renderRoute('/receivables/balances');

    const table = await screen.findByRole('table', { name: 'Receivables' });
    const row = async (name: string) =>
      (await within(table).findByRole('link', { name })).closest('tr') as HTMLElement;
    const first = await row('Rahman General Store');
    expect(within(first).getByText(/39,500\.00/)).toBeInTheDocument();
    expect(within(first).getByText(/6,500\.00/)).toBeInTheDocument();
    expect(within(first).queryByText('Over limit')).not.toBeInTheDocument();
    const second = await row('Cash Mart');
    expect(within(second).getByText('Over limit')).toBeInTheDocument();
    expect(within(second).getByText('None yet')).toBeInTheDocument();
    expect(within(await row('Open Account Ltd')).getByText('No limit')).toBeInTheDocument();
    expect(within(first).getByRole('link', { name: 'Rahman General Store' })).toHaveAttribute(
      'href',
      '/receivables/balances/ret-1',
    );
  });

  it('puts search, route and over-limit filters in the URL and starts again from the first page', async () => {
    signInWith(READ);
    const requests: URL[] = [];
    server.use(
      ...lookups(),
      http.get(api('/receivables/balances'), ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json(page([balance()], 'c2'));
      }),
    );
    const { router } = await renderRoute('/receivables/balances');
    await screen.findByText('Rahman General Store');
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(requests.some((url) => url.searchParams.has('cursor'))).toBe(true));

    await userEvent.selectOptions(screen.getByLabelText('Credit limit'), 'Over the limit');
    await userEvent.selectOptions(screen.getByLabelText('Route'), 'Mirpur');
    await userEvent.type(screen.getByRole('searchbox'), 'rahman{Enter}');

    await waitFor(() => expect(router.state.location.search).toContain('q=rahman'));
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('q')).toBe('rahman'));
    expect(requests.at(-1)?.searchParams.get('overLimit')).toBe('true');
    expect(requests.at(-1)?.searchParams.get('routeId')).toBe('route-1');
    expect(requests.at(-1)?.searchParams.has('cursor')).toBe(false);
  });

  it('shows an error with retry', async () => {
    signInWith(READ);
    let calls = 0;
    server.use(
      ...lookups(),
      http.get(api('/receivables/balances'), () => {
        calls += 1;
        return calls === 1 ? problem(500, 'INTERNAL_ERROR') : HttpResponse.json(page([balance()]));
      }),
    );
    await renderRoute('/receivables/balances');
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Rahman General Store')).toBeInTheDocument();
  });

  it('needs receivables.read', async () => {
    signInWith(['orders.read']);
    await renderRoute('/receivables/balances');
    expect(await screen.findByText("You don't have access to this page")).toBeInTheDocument();
  });
});

describe('Retailer ledger (FE-3.05)', () => {
  beforeEach(() => authSession.reset());

  it('shows the balance and the ledger entries and filters by type', async () => {
    signInWith(['receivables.read']);
    const requests: URL[] = [];
    server.use(
      http.get(api('/receivables/balances/ret-1'), () => HttpResponse.json(balance())),
      http.get(api('/receivables/entries'), ({ request }) => {
        const url = new URL(request.url);
        requests.push(url);
        return HttpResponse.json(
          page(
            url.searchParams.get('type') === 'PAYMENT'
              ? [entry({ id: 'e3', type: 'PAYMENT', amount: money(-100000), documentNo: 'PAY-1' })]
              : [
                  entry(),
                  entry({
                    id: 'e2',
                    type: 'INVOICE',
                    amount: money(950000),
                    documentNo: 'INV-77',
                    refType: 'ORDER',
                    refId: 'ord-1',
                    actorType: 'SYSTEM',
                    actorLabel: null,
                  }),
                ],
          ),
        );
      }),
    );
    await renderRoute('/receivables/balances/ret-1');

    expect(
      await screen.findByRole('heading', { name: 'Rahman General Store' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/39,500\.00/)).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Ledger' });
    expect(requests[0]?.searchParams.get('retailerId')).toBe('ret-1');
    expect(await within(table).findByText('Opening balance')).toBeInTheDocument();
    expect(within(table).getByRole('link', { name: 'INV-77' })).toHaveAttribute(
      'href',
      '/orders/ord-1',
    );
    expect(within(table).getByText('Rahim Uddin')).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Type'), 'Payment');
    expect(await screen.findByText('PAY-1')).toBeInTheDocument();
    expect(requests.at(-1)?.searchParams.get('type')).toBe('PAYMENT');
  });

  it('shows a not found state for an unknown retailer', async () => {
    signInWith(['receivables.read']);
    server.use(http.get(api('/receivables/balances/nope'), () => problem(404, 'NOT_FOUND')));
    await renderRoute('/receivables/balances/nope');
    expect(await screen.findByRole('link', { name: 'Back to receivables' })).toBeInTheDocument();
  });
});

describe('Opening balances import (FE-3.05)', () => {
  beforeEach(() => {
    authSession.reset();
    // jsdom's FormData is not understood by Node's fetch; use Node's own (the browser has one).
    return new Response(new URLSearchParams('a=b'))
      .formData()
      .then((data) => vi.stubGlobal('FormData', data.constructor));
  });
  afterEach(() => vi.unstubAllGlobals());

  const upload = async () => {
    const file = new File(
      ['retailer_code,amount_minor,effective_date\nRT-0001,1,2026-01-01\n'],
      'opening.csv',
      {
        type: 'text/csv',
      },
    );
    await userEvent.upload(await screen.findByLabelText('CSV file'), file);
    await userEvent.click(screen.getByRole('button', { name: 'Upload and check' }));
  };

  it('explains the CSV format and lists earlier imports of this type only', async () => {
    signInWith(['imports.opening-balances']);
    const requests: URL[] = [];
    server.use(
      http.get(api('/imports'), ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json(
          page([
            importJob({
              id: 'imp-4',
              type: 'OPENING_BALANCES',
              status: 'COMPLETED',
              fileName: 'opening.csv',
            }),
          ]),
        );
      }),
    );
    await renderRoute('/receivables/opening-balances');

    expect(
      await screen.findByText(/retailer_code,amount_minor,effective_date/),
    ).toBeInTheDocument();
    expect(screen.getByText('All or nothing')).toBeInTheDocument();
    await waitFor(() => expect(requests[0]?.searchParams.get('type')).toBe('OPENING_BALANCES'));
    expect(await screen.findByRole('link', { name: 'opening.csv' })).toHaveAttribute(
      'href',
      '/receivables/opening-balances/imp-4',
    );
  });

  it('uploads to the opening-balances slug with a fresh key per attempt and opens the job', async () => {
    signInWith(['imports.opening-balances']);
    const keys: (string | null)[] = [];
    const slugs: string[] = [];
    server.use(
      http.get(api('/imports'), () => HttpResponse.json(page([]))),
      http.get(api('/imports/imp-9'), () =>
        HttpResponse.json(importJob({ id: 'imp-9', type: 'OPENING_BALANCES' })),
      ),
      http.post(api('/imports/:type'), ({ request, params }) => {
        keys.push(request.headers.get('Idempotency-Key'));
        slugs.push(String(params.type));
        return HttpResponse.json(importJob({ id: 'imp-9', type: 'OPENING_BALANCES' }), {
          status: 202,
        });
      }),
    );
    const { router } = await renderRoute('/receivables/opening-balances');

    await upload();

    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/receivables/opening-balances/imp-9'),
    );
    expect(slugs).toEqual(['opening-balances']);
    expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(await screen.findByRole('link', { name: 'Back to opening balances' })).toHaveAttribute(
      'href',
      '/receivables/opening-balances',
    );
  });

  it('says that opening balances are closed after the go-live date', async () => {
    signInWith(['imports.opening-balances']);
    server.use(
      http.get(api('/imports'), () => HttpResponse.json(page([]))),
      http.post(api('/imports/:type'), () => problem(422, 'OPENING_IMPORT_AFTER_GO_LIVE')),
    );
    const { router } = await renderRoute('/receivables/opening-balances');

    await upload();

    expect(await screen.findByText('Opening balances are closed')).toBeInTheDocument();
    expect(
      screen.getByText(/Opening data can only be imported before the go-live date/),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/receivables/opening-balances');
  });

  it('explains rows that already have an opening balance in the error report', async () => {
    signInWith(['imports.opening-balances']);
    server.use(
      http.get(api('/imports/imp-5'), () =>
        HttpResponse.json(
          importJob({
            id: 'imp-5',
            type: 'OPENING_BALANCES',
            status: 'FAILED',
            rowsTotal: 3,
            rowsProcessed: 3,
            rowsFailed: 1,
            errorReportUrl: '/x',
          }),
        ),
      ),
      http.get(
        api('/imports/imp-5/error-report'),
        () =>
          new HttpResponse(
            'row,column,code,message\n3,retailer_code,OPENING_IMPORT_ALREADY_APPLIED,RT-0002 already has an opening balance\n',
            { headers: { 'Content-Type': 'text/csv' } },
          ),
      ),
    );
    await renderRoute('/receivables/opening-balances/imp-5');

    const table = await screen.findByRole('table', { name: 'Error report' });
    expect(within(table).getByText('OPENING_IMPORT_ALREADY_APPLIED')).toBeInTheDocument();
    expect(
      within(table).getByText('This retailer already has an opening balance. Remove the row.'),
    ).toBeInTheDocument();
    expect(within(table).getByText('RT-0002 already has an opening balance')).toBeInTheDocument();
  });

  it('needs imports.opening-balances', async () => {
    signInWith(['imports.catalogue']);
    await renderRoute('/receivables/opening-balances');
    expect(await screen.findByText("You don't have access to this page")).toBeInTheDocument();
  });
});
