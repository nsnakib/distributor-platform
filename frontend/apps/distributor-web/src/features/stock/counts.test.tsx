import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { lookups, page, product, signInWith } from '../../../test/fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';
import { ME_ID, productHandlers, stockCount } from '../../../test/stock-fixtures';

const READ = ['stock.read', 'catalogue.read', 'warehouses.read'];
const COUNTER = [...READ, 'stock.adjust.request'];

describe('Cycle counts list and start (FE-4.03)', () => {
  beforeEach(() => authSession.reset());

  it('lists counts with their state and links to each one', async () => {
    signInWith(READ);
    const requests: URL[] = [];
    server.use(
      ...lookups(),
      http.get(api('/stock/counts'), ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json(
          page([
            stockCount(),
            stockCount({
              id: 'cnt-2',
              countNo: 'CNT-0002',
              status: 'SUBMITTED',
              submittedAt: '2026-12-13T10:00:00Z',
            }),
          ]),
        );
      }),
    );
    await renderRoute('/stock/counts?status=SUBMITTED');

    const table = await screen.findByRole('table', { name: 'Cycle counts' });
    expect(await within(table).findByRole('link', { name: 'CNT-0001' })).toHaveAttribute(
      'href',
      '/stock/counts/cnt-1',
    );
    expect(within(table).getByText('Counting')).toBeInTheDocument();
    expect(within(table).getByText('Submitted', { selector: 'span' })).toBeInTheDocument();
    expect(requests[0]?.searchParams.get('status')).toBe('SUBMITTED');
    expect(screen.queryByRole('button', { name: 'Start a count' })).not.toBeInTheDocument();
  });

  it('starts a count with an Idempotency-Key and opens it', async () => {
    signInWith(COUNTER);
    const calls: { body: unknown; key: string | null }[] = [];
    server.use(
      ...lookups(),
      ...productHandlers(),
      http.get(api('/stock/counts'), () => HttpResponse.json(page([]))),
      http.get(api('/stock/counts/cnt-1'), () => HttpResponse.json(stockCount())),
      http.post(api('/stock/counts'), async ({ request }) => {
        calls.push({ body: await request.json(), key: request.headers.get('Idempotency-Key') });
        return HttpResponse.json(stockCount(), { status: 201, headers: { ETag: '"1"' } });
      }),
    );
    const { router } = await renderRoute('/stock/counts');

    await userEvent.click(await screen.findByRole('button', { name: 'Start a count' }));
    const dialog = await screen.findByRole('dialog', { name: 'Start a cycle count' });
    await userEvent.type(within(dialog).getByLabelText('Note'), 'Aisle 3');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Start a count' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/stock/counts/cnt-1'));
    expect(calls[0]?.body).toEqual({ warehouseId: 'wh-1', note: 'Aisle 3' });
    expect(calls[0]?.key).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('shows why a count could not be started', async () => {
    signInWith(COUNTER);
    server.use(
      ...lookups(),
      http.get(api('/stock/counts'), () => HttpResponse.json(page([]))),
      http.post(api('/stock/counts'), () => problem(403, 'PERMISSION_DENIED')),
    );
    await renderRoute('/stock/counts');

    await userEvent.click(await screen.findByRole('button', { name: 'Start a count' }));
    const dialog = await screen.findByRole('dialog', { name: 'Start a cycle count' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Start a count' }));
    expect(await within(dialog).findByText(/don't have permission/)).toBeInTheDocument();
  });
});

describe('Cycle count (FE-4.03)', () => {
  beforeEach(() => authSession.reset());

  const juice = product({
    id: 'prod-2',
    sku: 'JUICE-1L',
    name: 'Juice 1 l',
    units: [
      {
        id: 'unit-9',
        productId: 'prod-2',
        unitName: 'PCS',
        factorToBase: 1,
        isBase: true,
        barcode: null,
        status: 'ACTIVE',
        createdAt: '2026-12-01T08:00:00Z',
        updatedAt: '2026-12-01T08:00:00Z',
        version: 1,
      },
    ],
  });

  it('hides the system quantity from the counter, saves, and submits', async () => {
    signInWith(COUNTER);
    let status: 'DRAFT' | 'SUBMITTED' = 'DRAFT';
    const puts: unknown[] = [];
    const submits: (string | null)[] = [];
    server.use(
      ...lookups(),
      ...productHandlers([product(), juice]),
      http.get(api('/products'), () => HttpResponse.json(page([juice]))),
      http.get(api('/stock/counts'), () => HttpResponse.json(page([]))),
      http.get(api('/stock/counts/cnt-1'), () =>
        HttpResponse.json(
          status === 'DRAFT'
            ? stockCount({
                // A careless server could include it: the screen must still not show it.
                lines: [
                  { productId: 'prod-1', countedBase: 30, systemQty: 777, varianceBase: null },
                ],
              })
            : stockCount({
                status: 'SUBMITTED',
                submittedAt: '2026-12-13T10:00:00Z',
                lines: [
                  { productId: 'prod-1', countedBase: 30, systemQty: 24, varianceBase: 6 },
                  { productId: 'prod-2', countedBase: 7, systemQty: 10, varianceBase: -3 },
                ],
              }),
        ),
      ),
      http.put(api('/stock/counts/cnt-1/lines'), async ({ request }) => {
        puts.push(await request.json());
        return HttpResponse.json(stockCount());
      }),
      http.post(api('/stock/counts/cnt-1/submit'), ({ request }) => {
        submits.push(request.headers.get('Idempotency-Key'));
        status = 'SUBMITTED';
        return HttpResponse.json(stockCount({ status: 'SUBMITTED' }));
      }),
    );
    await renderRoute('/stock/counts/cnt-1');

    expect(await screen.findByRole('heading', { name: 'Count CNT-0001' })).toBeInTheDocument();
    expect(await screen.findByLabelText('Counted quantity: Cola 250 ml')).toHaveValue('30');
    expect(screen.queryByText('777')).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'System' })).not.toBeInTheDocument();
    expect(screen.getByText('Count what you see')).toBeInTheDocument();

    // Add a second product and count 7 pieces; count the cola again in cases.
    await userEvent.type(screen.getByLabelText('Add a product'), 'juice');
    await userEvent.click(await screen.findByRole('button', { name: /Juice 1 l/ }));
    await userEvent.type(await screen.findByLabelText('Counted quantity: Juice 1 l'), '7');
    await userEvent.clear(screen.getByLabelText('Counted quantity: Cola 250 ml'));
    await userEvent.type(screen.getByLabelText('Counted quantity: Cola 250 ml'), '1');
    await userEvent.selectOptions(screen.getByLabelText('Unit: Cola 250 ml'), 'CASE (24 PCS)');
    expect(await screen.findByText('= 24 PCS')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Save progress' }));
    expect(await screen.findByText('Count saved.')).toBeInTheDocument();
    expect(puts).toEqual([
      {
        lines: [
          { productId: 'prod-1', countedBase: 24 },
          { productId: 'prod-2', countedBase: 7 },
        ],
      },
    ]);

    await userEvent.click(screen.getByRole('button', { name: 'Submit count' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Submit this count?' });
    expect(within(confirm).getByText(/2 products were counted/)).toBeInTheDocument();
    await userEvent.click(within(confirm).getByRole('button', { name: 'Submit count' }));

    // Submitting saves the lines first, then submits once; the result shows system quantities.
    expect(await screen.findByText('Count results', { selector: 'caption' })).toBeInTheDocument();
    expect(puts).toHaveLength(2);
    expect(submits).toHaveLength(1);
    expect(submits[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(screen.getByText('24')).toBeInTheDocument();
    expect(screen.getByText('+6')).toBeInTheDocument();
    expect(screen.getByText('-3')).toBeInTheDocument();
    expect(screen.getByText(/2 products differ from the system/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review pending adjustments' })).toHaveAttribute(
      'href',
      '/stock/adjustments?status=PENDING',
    );
    expect(screen.queryByRole('button', { name: 'Submit count' })).not.toBeInTheDocument();
  });

  it('blocks saving a quantity that is not a whole number', async () => {
    signInWith(COUNTER);
    let puts = 0;
    server.use(
      ...lookups(),
      ...productHandlers(),
      http.get(api('/stock/counts/cnt-1'), () =>
        HttpResponse.json(
          stockCount({
            lines: [{ productId: 'prod-1', countedBase: 5, systemQty: null, varianceBase: null }],
          }),
        ),
      ),
      http.put(api('/stock/counts/cnt-1/lines'), () => {
        puts += 1;
        return HttpResponse.json(stockCount());
      }),
    );
    await renderRoute('/stock/counts/cnt-1');

    const input = await screen.findByLabelText('Counted quantity: Cola 250 ml');
    await userEvent.clear(input);
    await userEvent.type(input, '2.5');

    expect(await screen.findByText('Enter a whole number.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save progress' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Submit count' })).toBeDisabled();
    expect(puts).toBe(0);
  });

  it('shows a refused save', async () => {
    signInWith(COUNTER);
    server.use(
      ...lookups(),
      ...productHandlers(),
      http.get(api('/stock/counts/cnt-1'), () =>
        HttpResponse.json(
          stockCount({
            lines: [{ productId: 'prod-1', countedBase: 5, systemQty: null, varianceBase: null }],
          }),
        ),
      ),
      http.put(api('/stock/counts/cnt-1/lines'), () => problem(422, 'STOCK_COUNT_INVALID')),
    );
    await renderRoute('/stock/counts/cnt-1');

    const input = await screen.findByLabelText('Counted quantity: Cola 250 ml');
    await userEvent.type(input, '1');
    await userEvent.click(screen.getByRole('button', { name: 'Save progress' }));
    expect(await screen.findByText(/a product twice or a negative quantity/)).toBeInTheDocument();
  });

  it('is read-only without stock.adjust.request', async () => {
    signInWith(READ);
    server.use(
      ...lookups(),
      ...productHandlers(),
      http.get(api('/stock/counts/cnt-1'), () =>
        HttpResponse.json(
          stockCount({
            lines: [{ productId: 'prod-1', countedBase: 5, systemQty: null, varianceBase: null }],
          }),
        ),
      ),
    );
    await renderRoute('/stock/counts/cnt-1');

    expect(await screen.findByLabelText('Counted quantity: Cola 250 ml')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Submit count' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save progress' })).not.toBeInTheDocument();
  });

  it('shows a closed count with no differences', async () => {
    signInWith(READ);
    server.use(
      ...lookups(),
      ...productHandlers(),
      http.get(api('/stock/counts/cnt-1'), () =>
        HttpResponse.json(
          stockCount({
            status: 'CLOSED',
            countedBy: ME_ID,
            lines: [{ productId: 'prod-1', countedBase: 24, systemQty: 24, varianceBase: 0 }],
          }),
        ),
      ),
    );
    await renderRoute('/stock/counts/cnt-1');

    expect(
      await screen.findByText('Every adjustment from this count has been decided.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Review pending adjustments' }),
    ).not.toBeInTheDocument();
  });

  it('reports a count that does not exist', async () => {
    signInWith(READ);
    server.use(
      ...lookups(),
      http.get(api('/stock/counts/missing'), () => problem(404, 'NOT_FOUND')),
    );
    await renderRoute('/stock/counts/missing');
    expect(await screen.findByText(/couldn't find this record/)).toBeInTheDocument();
  });
});
