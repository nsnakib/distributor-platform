import { authSession } from '@distributor/api-client';
import { api, meFixture, problem } from '@distributor/api-client/testing';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lookups, page, product, retailer, signInWith } from '../../../test/fixtures';
import { order, stockProblem } from '../../../test/order-fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';
import { createMemoryDraftStore, setDraftStore, type DraftStore } from './draft-store';
import type { OrderDraft } from './order-draft';

const PERMISSIONS = ['orders.read', 'orders.create', 'routes.read', 'warehouses.read'];
/** `tenant id : user id` of the `/me` fixture: where the draft of this user is kept. */
const DRAFT_KEY = '0193e0a1-0000-7000-8000-000000000001:0193e0a2-7c41-7d1e-9f5a-1b2c3d4e5f60';

let store: DraftStore;

const serveCatalogue = () =>
  server.use(
    ...lookups(),
    http.get(api('/retailers'), ({ request }) => {
      expect(new URL(request.url).searchParams.get('routeId')).toBe('route-1');
      return HttpResponse.json(page([retailer()]));
    }),
    http.get(api('/products'), () => HttpResponse.json(page([product()]))),
    http.get(api('/products/prod-1'), () => HttpResponse.json(product())),
  );

const pickRetailer = async () => {
  await userEvent.selectOptions(await screen.findByLabelText('Route'), 'Mirpur');
  await userEvent.click(await screen.findByRole('button', { name: /Rahman General Store/ }));
};

const addProduct = async () => {
  await userEvent.type(screen.getByLabelText('Add a product'), 'cola');
  await userEvent.click(await screen.findByRole('button', { name: /Cola 250 ml/ }));
  await screen.findByRole('list', { name: 'Products' });
};

const setQuantity = async (value: string) => {
  const input = screen.getByLabelText('Quantity');
  await userEvent.clear(input);
  await userEvent.type(input, value);
};

const savedDraft = async (): Promise<OrderDraft | undefined> => store.load(DRAFT_KEY);

describe('Create order (FE-3.02)', () => {
  beforeEach(() => {
    authSession.reset();
    store = createMemoryDraftStore();
    setDraftStore(store);
  });
  afterEach(() => setDraftStore(undefined));

  it('picks the retailer by route, adds a product and creates and submits in one call', async () => {
    signInWith(PERMISSIONS);
    serveCatalogue();
    const calls: {
      key: string | null;
      body: Record<string, unknown>;
      persisted: string | undefined;
    }[] = [];
    server.use(
      http.post(api('/orders'), async ({ request }) => {
        calls.push({
          key: request.headers.get('Idempotency-Key'),
          body: (await request.json()) as Record<string, unknown>,
          // The key is on the device before the request leaves.
          persisted: (await savedDraft())?.idempotencyKey,
        });
        return HttpResponse.json(order({ id: 'ord-9', status: 'ACCEPTED' }), { status: 201 });
      }),
      http.get(api('/orders/ord-9'), () => HttpResponse.json(order({ id: 'ord-9' }))),
      http.get(api('/orders/ord-9/history'), () => HttpResponse.json({ items: [] })),
    );
    const { router } = await renderRoute('/orders/new');

    await pickRetailer();
    await addProduct();
    await setQuantity('5');
    await userEvent.type(screen.getByLabelText('Manual discount'), '2.5');
    await userEvent.click(screen.getByRole('button', { name: 'Submit order' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/orders/ord-9'));
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body).toEqual({
      retailerId: 'ret-1',
      lines: [{ productId: 'prod-1', unitId: 'unit-1', quantity: 5, manualDiscountBps: 250 }],
      submit: true,
    });
    expect(calls[0]?.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(calls[0]?.persisted).toBe(calls[0]?.key);
    // The order exists now: the draft is gone from the device.
    expect(await savedDraft()).toBeUndefined();
  });

  it('keeps the draft on the device and restores it', async () => {
    signInWith(PERMISSIONS);
    serveCatalogue();
    const view = await renderRoute('/orders/new');
    await pickRetailer();
    await addProduct();
    await setQuantity('7');
    await waitFor(async () => expect((await savedDraft())?.lines[0]?.quantity).toBe('7'));
    expect((await savedDraft())?.retailer?.name).toBe('Rahman General Store');
    view.unmount();
    cleanup();

    await renderRoute('/orders/new');

    expect(await screen.findByText('Draft restored')).toBeInTheDocument();
    expect(await screen.findByText('Rahman General Store')).toBeInTheDocument();
    expect(screen.getByLabelText('Quantity')).toHaveValue('7');

    await userEvent.click(screen.getByRole('button', { name: 'Start over' }));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Start over' }));
    await waitFor(async () => expect(await savedDraft()).toBeUndefined());
    expect(screen.queryByText('Draft restored')).not.toBeInTheDocument();
  });

  it('asks for a retailer and a valid quantity before anything is sent', async () => {
    signInWith(PERMISSIONS);
    serveCatalogue();
    const post = vi.fn(() => HttpResponse.json(order(), { status: 201 }));
    server.use(http.post(api('/orders'), post));
    await renderRoute('/orders/new');

    await userEvent.click(await screen.findByRole('button', { name: 'Submit order' }));
    expect(await screen.findByText('Choose a retailer.')).toBeInTheDocument();
    expect(screen.getByText('No products added yet.')).toBeInTheDocument();

    await pickRetailer();
    await addProduct();
    await setQuantity('0');
    await userEvent.click(screen.getByRole('button', { name: 'Submit order' }));
    expect(
      await screen.findByText('Enter a whole number from 1 to 1,000,000.'),
    ).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('retries with the same Idempotency-Key and never creates a second order', async () => {
    signInWith(PERMISSIONS);
    serveCatalogue();
    const keys: (string | null)[] = [];
    server.use(
      http.post(api('/orders'), ({ request }) => {
        keys.push(request.headers.get('Idempotency-Key'));
        return keys.length < 3
          ? problem(503, 'SERVICE_UNAVAILABLE')
          : HttpResponse.json(order({ id: 'ord-9' }), { status: 201 });
      }),
      http.get(api('/orders/ord-9'), () => HttpResponse.json(order({ id: 'ord-9' }))),
      http.get(api('/orders/ord-9/history'), () => HttpResponse.json({ items: [] })),
    );
    const { router } = await renderRoute('/orders/new');
    await pickRetailer();
    await addProduct();

    await userEvent.click(screen.getByRole('button', { name: 'Submit order' }));
    await waitFor(() => expect(keys).toHaveLength(1));
    // The key is kept with the draft even though the request failed.
    expect((await savedDraft())?.idempotencyKey).toBe(keys[0]);
    await userEvent.click(await screen.findByRole('button', { name: 'Submit order' }));
    await waitFor(() => expect(keys).toHaveLength(2));
    await userEvent.click(await screen.findByRole('button', { name: 'Submit order' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/orders/ord-9'));
    expect(new Set(keys).size).toBe(1);
  });

  it('uses a new key for a changed order after an uncertain failure', async () => {
    signInWith(PERMISSIONS);
    serveCatalogue();
    const keys: (string | null)[] = [];
    server.use(
      http.post(api('/orders'), ({ request }) => {
        keys.push(request.headers.get('Idempotency-Key'));
        return problem(503, 'SERVICE_UNAVAILABLE');
      }),
    );
    await renderRoute('/orders/new');
    await pickRetailer();
    await addProduct();
    await userEvent.click(screen.getByRole('button', { name: 'Submit order' }));
    await waitFor(() => expect(keys).toHaveLength(1));

    await setQuantity('3');
    await userEvent.click(await screen.findByRole('button', { name: 'Submit order' }));

    await waitFor(() => expect(keys).toHaveLength(2));
    expect(keys[1]).not.toBe(keys[0]);
  });

  it('saves a server draft without submitting', async () => {
    signInWith(PERMISSIONS);
    serveCatalogue();
    let body: Record<string, unknown> = {};
    server.use(
      http.post(api('/orders'), async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          order({
            id: 'ord-8',
            status: 'DRAFT',
            orderNo: null,
            allowedActions: ['submit', 'edit'],
          }),
          { status: 201 },
        );
      }),
      http.get(api('/orders/ord-8'), () =>
        HttpResponse.json(
          order({ id: 'ord-8', status: 'DRAFT', orderNo: null, allowedActions: ['submit'] }),
        ),
      ),
      http.get(api('/orders/ord-8/history'), () => HttpResponse.json({ items: [] })),
    );
    const { router } = await renderRoute('/orders/new');
    await pickRetailer();
    await addProduct();

    await userEvent.click(screen.getByRole('button', { name: 'Save as draft' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/orders/ord-8'));
    expect('submit' in body).toBe(false);
  });

  it('shows short lines, reduces the draft to available and submits again with a new key', async () => {
    signInWith(PERMISSIONS);
    serveCatalogue();
    const calls: { key: string | null; quantity: unknown }[] = [];
    server.use(
      http.post(api('/orders'), async ({ request }) => {
        const body = (await request.json()) as { lines: { quantity: number }[] };
        calls.push({
          key: request.headers.get('Idempotency-Key'),
          quantity: body.lines[0]?.quantity,
        });
        return calls.length === 1
          ? problem(
              422,
              'STOCK_INSUFFICIENT',
              stockProblem([
                { index: 0, productId: 'prod-1', requestedBase: 300, availableBase: 200 },
              ]),
            )
          : HttpResponse.json(order({ id: 'ord-9' }), { status: 201 });
      }),
      http.get(api('/orders/ord-9'), () => HttpResponse.json(order({ id: 'ord-9' }))),
      http.get(api('/orders/ord-9/history'), () => HttpResponse.json({ items: [] })),
    );
    const { router } = await renderRoute('/orders/new');
    await pickRetailer();
    await addProduct();
    await setQuantity('300');

    await userEvent.click(screen.getByRole('button', { name: 'Submit order' }));
    const panel = await screen.findByRole('alert');
    expect(within(panel).getByText('Not enough stock')).toBeInTheDocument();
    expect(within(panel).getByText('Ordered 300 PCS, available 200 PCS')).toBeInTheDocument();

    await userEvent.click(within(panel).getByRole('button', { name: 'Reduce to available' }));
    await waitFor(() => expect(screen.getByLabelText('Quantity')).toHaveValue('200'));
    await userEvent.click(screen.getByRole('button', { name: 'Submit again' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/orders/ord-9'));
    expect(calls.map((call) => call.quantity)).toEqual([300, 200]);
    expect(calls[1]?.key).not.toBe(calls[0]?.key);
  });

  it('carries the warnings of the created order to its page', async () => {
    signInWith(PERMISSIONS);
    serveCatalogue();
    server.use(
      http.post(api('/orders'), () =>
        HttpResponse.json(
          order({
            id: 'ord-9',
            warnings: [
              {
                code: 'FREE_GOODS_REDUCED',
                detail: 'Reduced.',
                pointer: '/lines/1',
                data: { requestedBase: 12, allocatedBase: 5 },
              },
            ],
          }),
          { status: 201 },
        ),
      ),
      http.get(api('/orders/ord-9'), () => HttpResponse.json(order({ id: 'ord-9' }))),
      http.get(api('/orders/ord-9/history'), () => HttpResponse.json({ items: [] })),
    );
    await renderRoute('/orders/new');
    await pickRetailer();
    await addProduct();
    await userEvent.click(screen.getByRole('button', { name: 'Submit order' }));

    expect(
      await screen.findByText(/A free item was reduced to the stock available: 12 wanted, 5 given/),
    ).toBeInTheDocument();
  });

  it('hides the manual discount from users who are not staff', async () => {
    authSession.reset();
    signInWith(PERMISSIONS);
    server.use(
      http.get(api('/me'), () =>
        HttpResponse.json(meFixture({ permissions: PERMISSIONS, userType: 'RETAILER' })),
      ),
    );
    serveCatalogue();
    await renderRoute('/orders/new');
    await pickRetailer();
    await addProduct();
    expect(screen.queryByLabelText('Manual discount')).not.toBeInTheDocument();
  });

  it('keeps editing offline but blocks saving and submitting', async () => {
    signInWith(PERMISSIONS);
    serveCatalogue();
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    await renderRoute('/orders/new');

    expect(await screen.findByText("You're offline")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Submit order' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save as draft' })).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Note'), 'call before delivery');
    await waitFor(async () => expect((await savedDraft())?.note).toBe('call before delivery'));
  });

  it('needs orders.create', async () => {
    signInWith(['orders.read']);
    await renderRoute('/orders/new');
    expect(await screen.findByText("You don't have access to this page")).toBeInTheDocument();
  });
});
