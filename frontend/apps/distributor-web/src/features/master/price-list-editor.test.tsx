import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lookups, page, priceList, signInWith } from '../../../test/fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';

const items = [
  {
    id: 'i-1',
    productId: 'prod-1',
    sku: 'COLA-250',
    productName: 'Cola 250 ml',
    unitId: 'unit-1',
    unitName: 'PCS',
    priceMinor: 4000,
    version: 1,
  },
  {
    id: 'i-2',
    productId: 'prod-1',
    sku: 'COLA-250',
    productName: 'Cola 250 ml',
    unitId: 'unit-2',
    unitName: 'CASE',
    priceMinor: 90000,
    version: 1,
  },
];
const PERMISSIONS = ['pricing.read', 'pricing.manage', 'catalogue.read'];

describe('Price list items editor (FE-2.03)', () => {
  beforeEach(() => authSession.reset());

  const handlers = () => [
    ...lookups(),
    http.get(api('/price-lists/pl-1'), () => HttpResponse.json(priceList({ version: 6 }))),
    http.get(api('/price-lists/pl-1/items'), () => HttpResponse.json(page(items))),
  ];

  it('shows prices as exact decimals and saves only the changed rows in one batch', async () => {
    signInWith(PERMISSIONS);
    const put = vi.fn();
    server.use(
      ...handlers(),
      http.put(api('/price-lists/pl-1/items'), async ({ request }) => {
        put({ body: await request.json(), ifMatch: request.headers.get('If-Match') });
        return HttpResponse.json(priceList({ version: 7 }));
      }),
    );
    await renderRoute('/master/price-lists/pl-1');

    const first = await screen.findByLabelText('Price of Cola 250 ml (PCS)');
    expect(first).toHaveValue('40.00');
    expect(screen.getByLabelText('Price of Cola 250 ml (CASE)')).toHaveValue('900.00');
    expect(screen.getByText('No unsaved changes.')).toBeInTheDocument();

    await userEvent.clear(first);
    await userEvent.type(first, '41.25');
    expect(screen.getByText('1 unsaved change')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save prices' }));

    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(put).toHaveBeenCalledWith({
      body: { items: [{ productId: 'prod-1', unitId: 'unit-1', priceMinor: 4125 }] },
      ifMatch: '"6"',
    });
  });

  it('does not allow saving an invalid price', async () => {
    signInWith(PERMISSIONS);
    server.use(...handlers());
    await renderRoute('/master/price-lists/pl-1');

    const first = await screen.findByLabelText('Price of Cola 250 ml (PCS)');
    await userEvent.clear(first);
    await userEvent.type(first, '1.234');
    expect(screen.getByRole('button', { name: 'Save prices' })).toBeDisabled();
  });

  it('shows the conflict prompt on 412 with the saved price next to the typed one', async () => {
    signInWith(PERMISSIONS);
    server.use(
      ...handlers(),
      http.put(api('/price-lists/pl-1/items'), () => problem(412, 'VERSION_CONFLICT')),
    );
    await renderRoute('/master/price-lists/pl-1');

    const first = await screen.findByLabelText('Price of Cola 250 ml (PCS)');
    await userEvent.clear(first);
    await userEvent.type(first, '50');
    await userEvent.click(screen.getByRole('button', { name: 'Save prices' }));

    const dialog = await screen.findByRole('alertdialog', { name: 'Someone else changed this' });
    expect(within(dialog).getByText(/COLA-250 · Cola 250 ml \(PCS\)/)).toBeInTheDocument();
  });

  it('removes one price after confirming', async () => {
    signInWith(PERMISSIONS);
    const del = vi.fn();
    server.use(
      ...handlers(),
      http.delete(api('/price-lists/pl-1/items/i-2'), () => {
        del();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await renderRoute('/master/price-lists/pl-1');

    await userEvent.click(
      await screen.findByRole('button', { name: 'Remove price of Cola 250 ml (CASE)' }),
    );
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(del).toHaveBeenCalled());
  });

  it('is read-only without pricing.manage', async () => {
    signInWith(['pricing.read', 'catalogue.read']);
    server.use(...handlers());
    await renderRoute('/master/price-lists/pl-1');

    expect(await screen.findByText(/900\.00/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save prices' })).not.toBeInTheDocument();
  });
});
