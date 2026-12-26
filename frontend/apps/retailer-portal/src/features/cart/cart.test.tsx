import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { renderRoute } from '../../../test/render';
import { api, get, heading, json, problem, send, use, waitForCalls } from '../../../test/helpers';
import { bdt, cartLine, cartWith, emptyCart, ID, signIn } from '../../../test/fixtures';

const schemeLine = cartLine({
  productId: ID.juice,
  unitId: ID.juicePiece,
  productName: 'Mango Juice 1 L',
  quantity: 10,
  unitPrice: bdt(12000),
  grossAmount: bdt(120000),
  scheme: { id: 's1', name: 'Mango promo', type: 'BUY_X_GET_Y' },
  discount: bdt(6000),
  netAmount: bdt(114000),
  lineTotal: bdt(114000),
  availability: 'LOW',
});

describe('Cart', () => {
  it('lists lines with price, line total, scheme saving, availability and totals', async () => {
    signIn();
    const cart = cartWith([cartLine(), schemeLine], {
      freeLines: [
        {
          productId: ID.juice,
          unitId: ID.juicePiece,
          sku: 'JUICE-1L',
          productName: 'Mango Juice 1 L',
          quantity: 1,
          quantityBase: 1,
          schemeName: 'Mango promo',
        },
      ],
      totals: { gross: bdt(125000), discount: bdt(6000), tax: bdt(0), total: bdt(119000) },
    });
    use(get('/portal/cart', cart));
    await renderRoute('/cart');

    expect(await heading('Cola 250 ml')).toBeInTheDocument();
    expect(screen.getByText('Mango promo: you save BDT 60.00')).toBeInTheDocument();
    expect(screen.getByText('Free: 1 × Mango Juice 1 L')).toBeInTheDocument();
    expect(screen.getByText('Low stock')).toBeInTheDocument();
    expect(screen.getByText('In stock')).toBeInTheDocument();
    expect(screen.getByText('−BDT 60.00')).toBeInTheDocument();
    expect(screen.getByText('BDT 1,190.00')).toBeInTheDocument();
    expect(screen.getByText('Prices include tax.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to checkout' })).toHaveAttribute(
      'href',
      '/checkout',
    );
  });

  it('shows the tax line when prices do not include tax', async () => {
    signIn();
    use(
      get(
        '/portal/cart',
        cartWith([cartLine()], {
          pricesIncludeTax: false,
          totals: { gross: bdt(5000), discount: bdt(0), tax: bdt(750), total: bdt(5750) },
        }),
      ),
    );
    await renderRoute('/cart');
    expect(await screen.findByText('Tax')).toBeInTheDocument();
    expect(screen.getByText('BDT 7.50')).toBeInTheDocument();
    expect(screen.queryByText('Prices include tax.')).toBeNull();
  });

  it('has a friendly empty state that leads to the catalogue', async () => {
    signIn();
    await renderRoute('/cart');
    expect(await screen.findByText('Your cart is empty')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse the catalogue' })).toHaveAttribute(
      'href',
      '/catalogue',
    );
    expect(screen.queryByRole('link', { name: 'Go to checkout' })).toBeNull();
  });

  it('writes the new quantity with the version it saw (If-Match)', async () => {
    signIn();
    const put = vi.fn();
    use(
      get('/portal/cart', cartWith([cartLine({ quantity: 2 })], { version: 5 })),
      send(
        'put',
        '/portal/cart',
        () => json(cartWith([cartLine({ quantity: 3 })], { version: 6 })),
        put,
      ),
    );
    await renderRoute('/cart');
    await userEvent.click(await screen.findByRole('button', { name: 'More: Cola 250 ml' }));

    await waitForCalls(put);
    const [body, request] = put.mock.calls[0] as [unknown, Request];
    expect(body).toEqual({ items: [{ productId: ID.cola, unitId: ID.colaPiece, quantity: 3 }] });
    expect(request.headers.get('If-Match')).toBe('"5"');
    await waitFor(() => expect(screen.getByLabelText('Quantity: Cola 250 ml')).toHaveValue('3'));
  });

  it('removes a line by sending the cart without it', async () => {
    signIn();
    const put = vi.fn();
    use(
      get('/portal/cart', cartWith([cartLine(), schemeLine])),
      send('put', '/portal/cart', () => json(cartWith([schemeLine], { version: 4 })), put),
    );
    await renderRoute('/cart');
    await userEvent.click(
      await screen.findByRole('button', { name: 'Remove Cola 250 ml from the cart' }),
    );
    await waitForCalls(put);
    expect(
      (put.mock.calls[0]?.[0] as { items: { productId: string }[] }).items.map((i) => i.productId),
    ).toEqual([ID.juice]);
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Cola 250 ml' })).toBeNull());
  });

  it('on CART_VERSION_CONFLICT loads the cart again and retries once with the new version', async () => {
    signIn();
    let carts = 0;
    const puts: { version: string | null; items: unknown }[] = [];
    use(
      http.get(api('/portal/cart'), () => {
        carts += 1;
        // The first read is stale; the read after the conflict is the server's current cart.
        return HttpResponse.json(
          carts === 1
            ? cartWith([cartLine({ quantity: 2 })], { version: 3 })
            : cartWith([cartLine({ quantity: 2 })], { version: 7 }),
        );
      }),
      http.put(api('/portal/cart'), async ({ request }) => {
        const version = request.headers.get('If-Match');
        puts.push({ version, items: ((await request.json()) as { items: unknown }).items });
        return version === '"7"'
          ? HttpResponse.json(cartWith([cartLine({ quantity: 3 })], { version: 8 }))
          : problem(412, 'CART_VERSION_CONFLICT');
      }),
    );
    await renderRoute('/cart');
    await userEvent.click(await screen.findByRole('button', { name: 'More: Cola 250 ml' }));

    await waitFor(() => expect(puts).toHaveLength(2));
    expect(puts.map((entry) => entry.version)).toEqual(['"3"', '"7"']);
    await waitFor(() => expect(screen.getByLabelText('Quantity: Cola 250 ml')).toHaveValue('3'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('explains a second conflict instead of looping, and shows the latest cart', async () => {
    signIn();
    const puts = vi.fn();
    use(
      get('/portal/cart', cartWith([cartLine({ quantity: 2 })], { version: 3 })),
      send('put', '/portal/cart', () => problem(412, 'CART_VERSION_CONFLICT'), puts),
    );
    await renderRoute('/cart');
    await userEvent.click(await screen.findByRole('button', { name: 'More: Cola 250 ml' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your cart was changed somewhere else',
    );
    expect(puts).toHaveBeenCalledTimes(2);
    // The optimistic number is dropped: the screen shows what the server has.
    expect(screen.getByLabelText('Quantity: Cola 250 ml')).toHaveValue('2');
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows other save errors in plain words', async () => {
    signIn();
    use(
      get('/portal/cart', cartWith([cartLine({ quantity: 2 })])),
      send('put', '/portal/cart', () => problem(503, 'SERVICE_UNAVAILABLE')),
    );
    await renderRoute('/cart');
    await userEvent.click(await screen.findByRole('button', { name: 'More: Cola 250 ml' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The service is unavailable right now',
    );
  });

  it('keeps lines that cannot be ordered visible and lets the retailer remove them', async () => {
    signIn();
    const put = vi.fn();
    use(
      get(
        '/portal/cart',
        cartWith([cartLine()], {
          unavailable: [
            { productId: ID.juice, unitId: ID.juicePiece, quantity: 4, reason: 'NO_PRICE' },
          ],
        }),
      ),
      send('put', '/portal/cart', () => json(cartWith([cartLine()], { version: 9 })), put),
    );
    await renderRoute('/cart');
    expect(await screen.findByText(/has no price for your shop/)).toBeInTheDocument();
    const section = screen
      .getByRole('heading', { name: 'Not available right now' })
      .closest('section');
    await userEvent.click(within(section!).getByRole('button', { name: 'Remove' }));
    await waitForCalls(put);
    expect((put.mock.calls[0]?.[0] as { items: unknown[] }).items).toHaveLength(1);
  });

  it('keeps unavailable lines when another line changes (nothing is lost silently)', async () => {
    signIn();
    const put = vi.fn();
    use(
      get(
        '/portal/cart',
        cartWith([cartLine({ quantity: 2 })], {
          unavailable: [
            { productId: ID.juice, unitId: ID.juicePiece, quantity: 4, reason: 'UNAVAILABLE' },
          ],
        }),
      ),
      send(
        'put',
        '/portal/cart',
        () => json(cartWith([cartLine({ quantity: 3 })], { version: 9 })),
        put,
      ),
    );
    await renderRoute('/cart');
    await userEvent.click(await screen.findByRole('button', { name: 'More: Cola 250 ml' }));
    await waitForCalls(put);
    expect((put.mock.calls[0]?.[0] as { items: unknown[] }).items).toHaveLength(2);
  });

  it('empties the cart after a confirmation', async () => {
    signIn();
    const del = vi.fn();
    use(
      get('/portal/cart', cartWith([cartLine()])),
      http.delete(api('/portal/cart'), () => {
        del();
        return HttpResponse.json(emptyCart({ version: 4 }));
      }),
    );
    await renderRoute('/cart');
    await userEvent.click(await screen.findByRole('button', { name: 'Empty the cart' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Empty the cart?');
    await userEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Empty the cart' }),
    );
    expect(await screen.findByText('Your cart is empty')).toBeInTheDocument();
    expect(del).toHaveBeenCalledOnce();
  });

  it('says how many products "order again" had to leave out', async () => {
    signIn();
    use(get('/portal/cart', cartWith([cartLine()])));
    await renderRoute({ pathname: '/cart', state: { skipped: 2 } });
    expect(
      await screen.findByText('2 products are no longer available and were left out.'),
    ).toBeInTheDocument();
  });

  it('blocks changes and checkout while offline and says why', async () => {
    signIn();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    use(get('/portal/cart', cartWith([cartLine()])));
    await renderRoute('/cart');
    expect(await screen.findByRole('button', { name: 'More: Cola 250 ml' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Go to checkout' })).toBeDisabled();
    expect(screen.getByText('Connect to the internet to place your order.')).toBeInTheDocument();
  });

  it('shows an error state with a retry when the cart cannot be loaded', async () => {
    signIn();
    use(http.get(api('/portal/cart'), () => problem(500, 'INTERNAL_ERROR')));
    await renderRoute('/cart');
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on our side');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});
