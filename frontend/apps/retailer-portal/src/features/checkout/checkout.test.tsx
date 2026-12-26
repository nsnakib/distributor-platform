import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { renderRoute } from '../../../test/render';
import { api, get, heading, json, problem, send, use, waitForCalls } from '../../../test/helpers';
import {
  cartLine,
  cartWith,
  emptyCart,
  ID,
  orderDetail,
  placedOrder,
  signIn,
} from '../../../test/fixtures';

const cart = () => cartWith([cartLine({ quantity: 24 })], { version: 6 });

const stockShort = () =>
  problem(409, 'STOCK_INSUFFICIENT', {
    errors: [
      {
        code: 'STOCK_INSUFFICIENT',
        pointer: '/productId',
        data: { productId: ID.cola, requestedBase: 24, availableBase: 10 },
      },
    ],
  });

const place = () => screen.findByRole('button', { name: 'Place order' });

describe('Checkout', () => {
  it('summarises the cart and places the order with the cart version and a note', async () => {
    signIn();
    const post = vi.fn();
    use(
      get('/portal/cart', cart()),
      send('post', '/portal/orders', () => json(placedOrder({ id: ID.order })), post),
      get(`/portal/orders/${ID.order}`, orderDetail()),
    );
    const view = await renderRoute('/checkout');
    expect(await screen.findByText('Cola 250 ml × 24 Piece')).toBeInTheDocument();
    await userEvent.type(
      screen.getByLabelText('Note for your distributor'),
      '  Leave at the back door ',
    );
    await userEvent.click(await place());

    await waitForCalls(post);
    expect(post.mock.calls[0]?.[0]).toEqual({ cartVersion: 6, note: 'Leave at the back door' });
    await waitFor(() => expect(view.location().pathname).toBe(`/orders/${ID.order}/placed`));
    expect(await heading('Order placed')).toBeInTheDocument();
    expect(screen.getByText('SO-000101')).toBeInTheDocument();
  });

  it('sends an Idempotency-Key and does not ask for reduceToAvailable by default', async () => {
    signIn();
    const post = vi.fn();
    use(
      get('/portal/cart', cart()),
      send('post', '/portal/orders', () => json(placedOrder()), post),
    );
    await renderRoute('/checkout');
    await userEvent.click(await place());
    await waitForCalls(post);
    const [body, request] = post.mock.calls[0] as [Record<string, unknown>, Request];
    expect(request.headers.get('Idempotency-Key')).toMatch(/\S{8,}/);
    expect(body).not.toHaveProperty('reduceToAvailable');
  });

  it('sends reduceToAvailable when the retailer asks for it', async () => {
    signIn();
    const post = vi.fn();
    use(
      get('/portal/cart', cart()),
      send('post', '/portal/orders', () => json(placedOrder()), post),
    );
    await renderRoute('/checkout');
    await userEvent.click(
      await screen.findByLabelText('If something is short, order what is in stock'),
    );
    await userEvent.click(await place());
    await waitForCalls(post);
    expect(post.mock.calls[0]?.[0]).toMatchObject({ reduceToAvailable: true });
  });

  it('reuses the same Idempotency-Key when the outcome was uncertain, so nothing is ordered twice', async () => {
    signIn();
    const keys: (string | null)[] = [];
    let attempt = 0;
    use(
      get('/portal/cart', cart()),
      http.post(api('/portal/orders'), ({ request }) => {
        keys.push(request.headers.get('Idempotency-Key'));
        attempt += 1;
        return attempt === 1
          ? problem(503, 'SERVICE_UNAVAILABLE')
          : HttpResponse.json(placedOrder());
      }),
    );
    await renderRoute('/checkout');
    await userEvent.click(await place());
    expect(await screen.findByText(/your order will not be placed twice/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(keys).toHaveLength(2));
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
  });

  it('uses a new key after the server clearly refused the first attempt', async () => {
    signIn();
    const keys: (string | null)[] = [];
    use(
      get('/portal/cart', cart()),
      http.post(api('/portal/orders'), ({ request }) => {
        keys.push(request.headers.get('Idempotency-Key'));
        return problem(409, 'CART_EMPTY');
      }),
    );
    await renderRoute('/checkout');
    await userEvent.click(await place());
    await waitFor(() => expect(keys).toHaveLength(1));
    await screen.findByRole('alert');
    await userEvent.click(screen.getByRole('button', { name: 'Place order' }));
    await waitFor(() => expect(keys).toHaveLength(2));
    expect(keys[1]).not.toBe(keys[0]);
  });

  it('shows what is short and nothing is ordered when stock is insufficient', async () => {
    signIn();
    use(
      get('/portal/cart', cart()),
      send('post', '/portal/orders', () => stockShort()),
    );
    await renderRoute('/checkout');
    await userEvent.click(await place());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Some items are not available in the quantity you wanted');
    expect(
      within(alert).getByText('Cola 250 ml: you asked for 24, only 10 available'),
    ).toBeInTheDocument();
    expect(within(alert).getByRole('link', { name: 'Edit cart' })).toHaveAttribute('href', '/cart');
  });

  it('"Order what is available" repeats the order with reduceToAvailable and shows what was lowered', async () => {
    signIn();
    const bodies: Record<string, unknown>[] = [];
    use(
      get('/portal/cart', cart()),
      http.post(api('/portal/orders'), async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        bodies.push(body);
        return body.reduceToAvailable
          ? HttpResponse.json(
              placedOrder({
                id: ID.order,
                reducedLines: [{ productId: ID.cola, requestedBase: 24, availableBase: 10 }],
              }),
            )
          : stockShort();
      }),
    );
    const view = await renderRoute('/checkout');
    await userEvent.click(await place());
    await userEvent.click(await screen.findByRole('button', { name: "Order what's available" }));

    await waitFor(() => expect(view.location().pathname).toBe(`/orders/${ID.order}/placed`));
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toMatchObject({ reduceToAvailable: true });
    expect(
      await screen.findByText('Cola 250 ml: you asked for 24, we ordered 10'),
    ).toBeInTheDocument();
    expect(screen.getByText('Some quantities were lowered')).toBeInTheDocument();
  });

  it('reloads the cart when it changed elsewhere (CART_VERSION_CONFLICT) and says so', async () => {
    signIn();
    let carts = 0;
    use(
      http.get(api('/portal/cart'), () => {
        carts += 1;
        return HttpResponse.json(cart());
      }),
      send('post', '/portal/orders', () => problem(412, 'CART_VERSION_CONFLICT')),
    );
    await renderRoute('/checkout');
    await userEvent.click(await place());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your cart changed since you last looked at it',
    );
    await waitFor(() => expect(carts).toBeGreaterThanOrEqual(2));
  });

  it('explains CART_EMPTY', async () => {
    signIn();
    use(
      get('/portal/cart', cart()),
      send('post', '/portal/orders', () => problem(409, 'CART_EMPTY')),
    );
    await renderRoute('/checkout');
    await userEvent.click(await place());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your cart is empty. Add a product first.',
    );
  });

  it('shows an empty cart as an empty state, not a form', async () => {
    signIn();
    use(get('/portal/cart', emptyCart()));
    await renderRoute('/checkout');
    expect(await screen.findByText('Your cart is empty')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Place order' })).toBeNull();
  });

  it('cannot be submitted offline', async () => {
    signIn();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    use(get('/portal/cart', cart()));
    await renderRoute('/checkout');
    expect(await place()).toBeDisabled();
    expect(screen.getByText('Connect to the internet to place your order.')).toBeInTheDocument();
  });

  it('shows the under-review message for an order put on hold', async () => {
    signIn();
    use(
      get('/portal/cart', cart()),
      send('post', '/portal/orders', () =>
        json(placedOrder({ id: ID.order, status: 'ON_HOLD', displayStatus: 'UNDER_REVIEW' })),
      ),
    );
    await renderRoute('/checkout');
    await userEvent.click(await place());
    expect(
      await screen.findByText('Under review. Your distributor will confirm this order soon.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Track this order' })).toHaveAttribute(
      'href',
      `/orders/${ID.order}`,
    );
  });

  it('reads the order again when the confirmation page is reloaded', async () => {
    signIn();
    use(get(`/portal/orders/${ID.order}`, orderDetail({ id: ID.order })));
    await renderRoute(`/orders/${ID.order}/placed`);
    expect(await heading('Order placed')).toBeInTheDocument();
    expect(screen.getByText('SO-000101')).toBeInTheDocument();
  });
});
