import { authSession } from '@distributor/api-client';
import { api } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { lookups, page, signInWith } from '../../../test/fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';
import { movement, productHandlers } from '../../../test/stock-fixtures';
import { dayBoundary } from './day-boundary';

const READ = ['stock.read', 'catalogue.read', 'warehouses.read'];

describe('dayBoundary', () => {
  it('turns a calendar day into the start or end instant', () => {
    expect(dayBoundary('2026-12-10', false)).toBe(
      new Date('2026-12-10T00:00:00.000').toISOString(),
    );
    expect(dayBoundary('2026-12-10', true)).toBe(new Date('2026-12-10T23:59:59.999').toISOString());
    expect(dayBoundary('10/12/2026', false)).toBeUndefined();
    expect(dayBoundary('', true)).toBeUndefined();
  });
});

describe('Product ledger (FE-4.01)', () => {
  beforeEach(() => authSession.reset());

  it('shows one product ledger with signed quantities in cases and pieces', async () => {
    signInWith(READ);
    const requests: URL[] = [];
    server.use(
      ...lookups(),
      ...productHandlers(),
      http.get(api('/stock/movements'), ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json(
          page([
            movement(),
            movement({
              id: 'mov-2',
              type: 'ADJUSTMENT_OUT',
              onHandDelta: -26,
              quantityBase: 26,
              reason: 'DAMAGED',
              refType: null,
              refId: null,
              actor: 'system:nightly',
            }),
          ]),
        );
      }),
    );
    await renderRoute('/stock/movements?productId=prod-1&warehouseId=wh-1');

    expect(
      await screen.findByRole('heading', { name: 'Stock ledger: Cola 250 ml' }),
    ).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Stock ledger' });
    expect(await within(table).findByText('Goods received')).toBeInTheDocument();
    expect(within(table).getByText('Adjustment (removed)')).toBeInTheDocument();
    expect(within(table).getByText('+48')).toBeInTheDocument();
    expect(within(table).getByText('-26')).toBeInTheDocument();
    expect(await within(table).findByText('2 CASE')).toBeInTheDocument();
    expect(within(table).getByText('−1 CASE + 2 PCS')).toBeInTheDocument();
    expect(within(table).getByText('DAMAGED')).toBeInTheDocument();
    expect(within(table).getByText('Another user')).toBeInTheDocument();
    expect(requests[0]?.searchParams.get('productId')).toBe('prod-1');
    expect(requests[0]?.searchParams.get('warehouseId')).toBe('wh-1');
    expect(requests[0]?.searchParams.get('limit')).toBe('50');
  });

  it('filters by type and date range and starts again from the first page', async () => {
    signInWith(READ);
    const requests: URL[] = [];
    server.use(
      ...lookups(),
      ...productHandlers(),
      http.get(api('/stock/movements'), ({ request }) => {
        const url = new URL(request.url);
        requests.push(url);
        return url.searchParams.get('cursor') === 'c2'
          ? HttpResponse.json(page([movement({ id: 'mov-9', type: 'DISPATCH', onHandDelta: -3 })]))
          : HttpResponse.json(page([movement()], 'c2'));
      }),
    );
    await renderRoute('/stock/movements');
    const table = await screen.findByRole('table', { name: 'Stock ledger' });
    await within(table).findByText('Goods received');

    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await within(table).findByText('Dispatched')).toBeInTheDocument();
    expect(requests.at(-1)?.searchParams.get('cursor')).toBe('c2');

    await userEvent.selectOptions(screen.getByLabelText('Type'), 'Dispatched');
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('type')).toBe('DISPATCH'));
    expect(requests.at(-1)?.searchParams.has('cursor')).toBe(false);

    await userEvent.type(screen.getByLabelText('From'), '2026-12-01');
    await userEvent.type(screen.getByLabelText('To'), '2026-12-31');
    await waitFor(() =>
      expect(requests.at(-1)?.searchParams.get('createdFrom')).toBe(
        new Date('2026-12-01T00:00:00.000').toISOString(),
      ),
    );
    await waitFor(() =>
      expect(requests.at(-1)?.searchParams.get('createdTo')).toBe(
        new Date('2026-12-31T23:59:59.999').toISOString(),
      ),
    );
  });

  it('shows the entries of one document and an empty state', async () => {
    signInWith(READ);
    const requests: URL[] = [];
    server.use(
      ...lookups(),
      http.get(api('/stock/movements'), ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json(page([]));
      }),
    );
    await renderRoute('/stock/movements?refId=0193e0a2-0000-7000-8000-00000000bbbb');

    expect(await screen.findByText(/Showing entries for/)).toBeInTheDocument();
    expect(await screen.findByText('No movements match these filters')).toBeInTheDocument();
    expect(requests[0]?.searchParams.get('refId')).toBe('0193e0a2-0000-7000-8000-00000000bbbb');
  });
});
