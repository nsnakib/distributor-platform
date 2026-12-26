import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { lookups, page, signInWith } from '../../../test/fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';
import { balance, productHandlers } from '../../../test/stock-fixtures';

const READ = ['stock.read', 'catalogue.read', 'warehouses.read'];

describe('Stock overview (FE-4.01)', () => {
  beforeEach(() => authSession.reset());

  it('lists balances with a case and piece breakdown and loads the next page', async () => {
    signInWith(READ);
    const requests: URL[] = [];
    server.use(
      ...lookups(),
      ...productHandlers(),
      http.get(api('/stock/balances'), ({ request }) => {
        const url = new URL(request.url);
        requests.push(url);
        return url.searchParams.get('cursor') === 'c2'
          ? HttpResponse.json(
              page([balance({ productId: 'prod-2', sku: 'JUICE-1L', productName: 'Juice 1 l' })]),
            )
          : HttpResponse.json(page([balance()], 'c2'));
      }),
    );
    await renderRoute('/stock');

    const table = await screen.findByRole('table', { name: 'Stock' });
    expect(await within(table).findByText('Cola 250 ml')).toBeInTheDocument();
    expect(within(table).getByText('Dhaka Central')).toBeInTheDocument();
    // 130 PCS on hand with CASE = 24 is 5 CASE + 10 PCS; 106 available is 4 CASE + 10 PCS.
    expect(await within(table).findByText('5 CASE + 10 PCS')).toBeInTheDocument();
    expect(within(table).getByText('4 CASE + 10 PCS')).toBeInTheDocument();
    expect(within(table).getByText('130')).toBeInTheDocument();
    expect(requests[0]?.searchParams.get('limit')).toBe('25');

    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await within(table).findByText('Juice 1 l')).toBeInTheDocument();
    expect(requests[1]?.searchParams.get('cursor')).toBe('c2');
  });

  it('sends the filters to the API and keeps them in the URL', async () => {
    signInWith(READ);
    const requests: URL[] = [];
    server.use(
      ...lookups(),
      ...productHandlers(),
      http.get(api('/stock/balances'), ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json(page([balance()]));
      }),
    );
    const { router } = await renderRoute('/stock');
    await screen.findByText('Cola 250 ml');

    await userEvent.selectOptions(await screen.findByLabelText('Warehouse'), 'Dhaka Central');
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('warehouseId')).toBe('wh-1'));
    await userEvent.selectOptions(await screen.findByLabelText('Category'), 'Beverages');
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('categoryId')).toBe('cat-1'));
    await userEvent.click(screen.getByRole('checkbox', { name: /Only low stock/ }));
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('lowStock')).toBe('true'));
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search by name or SKU' }),
      'cola{Enter}',
    );
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('q')).toBe('cola'));

    expect(router.state.location.search).toContain('lowStock=true');
    expect(requests.at(-1)?.searchParams.has('cursor')).toBe(false);
  });

  it('marks products with nothing available and links to the ledger', async () => {
    signInWith(READ);
    server.use(
      ...lookups(),
      ...productHandlers(),
      http.get(api('/stock/balances'), () =>
        HttpResponse.json(page([balance({ onHandBase: 24, reservedBase: 24, availableBase: 0 })])),
      ),
    );
    const { router } = await renderRoute('/stock');

    expect(await screen.findByText('Nothing available')).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Actions for Cola 250 ml' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'View ledger' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/stock/movements'));
    expect(router.state.location.search).toBe('?productId=prod-1&warehouseId=wh-1');
  });

  it('shows the adjustment and receipt actions only with their permissions', async () => {
    signInWith(READ);
    server.use(
      ...lookups(),
      ...productHandlers(),
      http.get(api('/stock/balances'), () => HttpResponse.json(page([balance()]))),
    );
    const view = await renderRoute('/stock');
    await screen.findByText('Cola 250 ml');
    expect(screen.queryByRole('link', { name: 'Receive goods' })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Actions for Cola 250 ml' }));
    expect(screen.queryByRole('menuitem', { name: 'Request adjustment' })).not.toBeInTheDocument();
    view.unmount();

    signInWith([...READ, 'stock.receive', 'stock.adjust.request']);
    await renderRoute('/stock');
    expect((await screen.findAllByRole('link', { name: 'Receive goods' })).length).toBeGreaterThan(
      0,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Actions for Cola 250 ml' }));
    expect(await screen.findByRole('menuitem', { name: 'Request adjustment' })).toBeInTheDocument();
  });

  it('explains an empty stock list and a failed request', async () => {
    signInWith(READ);
    server.use(
      ...lookups(),
      http.get(api('/stock/balances'), () => HttpResponse.json(page([]))),
    );
    const view = await renderRoute('/stock');
    expect(await screen.findByText('No stock yet')).toBeInTheDocument();
    view.unmount();

    server.use(http.get(api('/stock/balances'), () => problem(500, 'INTERNAL_ERROR')));
    await renderRoute('/stock');
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('shows the permission-denied state without stock.read', async () => {
    signInWith(['catalogue.read']);
    await renderRoute('/stock');
    expect(await screen.findByText(/permission/i)).toBeInTheDocument();
  });
});
