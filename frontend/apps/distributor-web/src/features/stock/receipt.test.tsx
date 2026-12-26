import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lookups, page, product, signInWith } from '../../../test/fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';
import { productHandlers, receipt } from '../../../test/stock-fixtures';

const PERMISSIONS = ['stock.read', 'stock.receive', 'catalogue.read', 'warehouses.read'];

const addCola = async (quantity: string, unit?: string) => {
  await userEvent.type(await screen.findByLabelText('Add a product'), 'cola');
  await userEvent.click(await screen.findByRole('button', { name: /Cola 250 ml/ }));
  if (unit) await userEvent.selectOptions(await screen.findByLabelText('Unit (line 1)'), unit);
  await userEvent.type(screen.getByLabelText('Quantity (line 1)'), quantity);
};

const catalogue = () => [
  ...lookups(),
  ...productHandlers(),
  http.get(api('/products'), () => HttpResponse.json(page([product()]))),
];

describe('Goods receipt (FE-4.02)', () => {
  beforeEach(() => authSession.reset());

  it('needs a product line before it calls the API', async () => {
    signInWith(PERMISSIONS);
    const post = vi.fn(() => HttpResponse.json(receipt(), { status: 201 }));
    server.use(...catalogue(), http.post(api('/stock/receipts'), post));
    await renderRoute('/stock/receipts/new');

    await userEvent.click(await screen.findByRole('button', { name: 'Post receipt' }));
    expect(await screen.findByText('Add at least one product.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('checks the quantity of each line', async () => {
    signInWith(PERMISSIONS);
    const post = vi.fn(() => HttpResponse.json(receipt(), { status: 201 }));
    server.use(...catalogue(), http.post(api('/stock/receipts'), post));
    await renderRoute('/stock/receipts/new');

    await addCola('0');
    await userEvent.click(screen.getByRole('button', { name: 'Post receipt' }));
    expect(await screen.findByText('Enter a whole number of at least 1.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('posts the receipt in the chosen unit with an Idempotency-Key and shows the result', async () => {
    signInWith(PERMISSIONS);
    const calls: { body: unknown; key: string | null }[] = [];
    server.use(
      ...catalogue(),
      http.post(api('/stock/receipts'), async ({ request }) => {
        calls.push({ body: await request.json(), key: request.headers.get('Idempotency-Key') });
        return HttpResponse.json(receipt(), { status: 201 });
      }),
    );
    await renderRoute('/stock/receipts/new');

    await userEvent.type(await screen.findByLabelText('Supplier reference'), 'DN-77');
    await addCola('2', 'CASE (24 PCS)');
    expect(await screen.findByText('= 48 PCS')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Post receipt' }));

    expect(await screen.findByText('Receipt posted')).toBeInTheDocument();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body).toEqual({
      warehouseId: 'wh-1',
      supplierRef: 'DN-77',
      lines: [{ productId: 'prod-1', unitId: 'unit-2', quantity: 2 }],
    });
    expect(calls[0]?.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(await screen.findByText('+48')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View in ledger' })).toHaveAttribute(
      'href',
      '/stock/movements?refId=0193e0a2-0000-7000-8000-00000000bbbb',
    );

    await userEvent.click(screen.getByRole('button', { name: 'Receive more goods' }));
    expect(await screen.findByRole('button', { name: 'Post receipt' })).toBeInTheDocument();
    expect(screen.getByText('No products added yet.')).toBeInTheDocument();
  });

  it('retries a failed request with the same key and a refused one with a new key', async () => {
    signInWith(PERMISSIONS);
    const keys: (string | null)[] = [];
    const answers = [
      () => problem(503, 'SERVICE_UNAVAILABLE'),
      () => problem(503, 'SERVICE_UNAVAILABLE'),
      () => problem(403, 'PERMISSION_DENIED'),
      () => HttpResponse.json(receipt(), { status: 201 }),
    ];
    server.use(
      ...catalogue(),
      http.post(api('/stock/receipts'), ({ request }) => {
        keys.push(request.headers.get('Idempotency-Key'));
        return answers[keys.length - 1]?.() ?? problem(500, 'INTERNAL_ERROR');
      }),
    );
    await renderRoute('/stock/receipts/new');

    await addCola('3');
    const submit = screen.getByRole('button', { name: 'Post receipt' });
    await userEvent.click(submit);
    await waitFor(() => expect(keys).toHaveLength(1));
    await userEvent.click(await screen.findByRole('button', { name: 'Post receipt' }));
    await waitFor(() => expect(keys).toHaveLength(2));
    // Network or server trouble: the retry replays the same request.
    expect(keys[1]).toBe(keys[0]);

    await userEvent.click(await screen.findByRole('button', { name: 'Post receipt' }));
    await waitFor(() => expect(keys).toHaveLength(3));
    expect(keys[2]).toBe(keys[0]);
    // A definite refusal ends that attempt: the next one is a new request.
    await userEvent.click(await screen.findByRole('button', { name: 'Post receipt' }));
    await waitFor(() => expect(keys).toHaveLength(4));
    expect(keys[3]).not.toBe(keys[0]);
    expect(await screen.findByText('Receipt posted')).toBeInTheDocument();
  });

  it('maps a server field error to the line it belongs to', async () => {
    signInWith(PERMISSIONS);
    server.use(
      ...catalogue(),
      http.post(api('/stock/receipts'), () =>
        problem(400, 'VALIDATION_FAILED', {
          errors: [{ pointer: '/lines/0/quantity', code: 'MAX_VALUE' }],
        }),
      ),
    );
    await renderRoute('/stock/receipts/new');

    await addCola('5');
    await userEvent.click(screen.getByRole('button', { name: 'Post receipt' }));
    expect(await screen.findByText('This value is too large.')).toBeInTheDocument();
  });

  it('needs stock.receive', async () => {
    signInWith(['stock.read']);
    await renderRoute('/stock/receipts/new');
    expect(await screen.findByText(/permission/i)).toBeInTheDocument();
  });
});
