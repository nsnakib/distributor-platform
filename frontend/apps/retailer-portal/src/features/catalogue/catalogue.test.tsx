import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { renderRoute } from '../../../test/render';
import {
  cartWith,
  categories,
  cartLine,
  cola,
  emptyCart,
  ID,
  juice,
  page,
  signIn,
} from '../../../test/fixtures';
import { api, get, heading, json, problem, send, use, waitForCalls } from '../../../test/helpers';

const catalogue = (items = [cola(), juice()]) => get('/portal/catalogue', page(items));
const withCategories = () => get('/portal/catalogue/categories', { items: categories() });

describe('Catalogue', () => {
  it('shows products with the retailer price, unit, availability text and scheme badges', async () => {
    signIn();
    use(catalogue(), withCategories());
    await renderRoute('/catalogue');

    expect(await heading('Cola 250 ml')).toBeInTheDocument();
    expect(screen.getByText(/25\.00/)).toBeInTheDocument();
    expect(screen.getByText(/120\.00/)).toBeInTheDocument();
    expect(screen.getByText('In stock')).toBeInTheDocument();
    expect(screen.getByText('Low stock')).toBeInTheDocument();
    expect(screen.getByText('Buy 10 get 1 free · from 10 Piece')).toBeInTheDocument();
    expect(screen.getByLabelText('Sold by')).toBeInTheDocument();
  });

  it('shows availability as text and an icon, never colour alone', async () => {
    signIn();
    use(catalogue([cola({ availability: 'OUT' })]), withCategories());
    await renderRoute('/catalogue');
    const hint = await screen.findAllByText('Out of stock');
    const first = hint[0];
    expect(first?.querySelector('svg')).not.toBeNull();
  });

  it('sends the typed search once, debounced, and keeps it in the URL', async () => {
    signIn();
    const spy = vi.fn();
    use(get('/portal/catalogue', page([cola()]), spy), withCategories());
    const { location } = await renderRoute('/catalogue');
    await heading('Cola 250 ml');
    spy.mockClear();

    await userEvent.type(screen.getByRole('searchbox'), 'col');
    await waitFor(() => expect(location().search).toBe('?q=col'));
    const searches = spy.mock.calls.map(([params]) => (params as URLSearchParams).get('q'));
    expect(searches).toEqual(['col']);
  });

  it('starts from the search in the URL', async () => {
    signIn();
    const spy = vi.fn();
    use(get('/portal/catalogue', page([cola()]), spy), withCategories());
    await renderRoute('/catalogue?q=cola');
    await heading('Cola 250 ml');
    expect(screen.getByRole('searchbox')).toHaveValue('cola');
    expect((spy.mock.calls[0]?.[0] as URLSearchParams).get('q')).toBe('cola');
  });

  it('filters by category chip and shows sub-categories of the chosen one', async () => {
    signIn();
    const spy = vi.fn();
    use(get('/portal/catalogue', page([cola()]), spy), withCategories());
    const { location } = await renderRoute('/catalogue');
    await heading('Cola 250 ml');

    await userEvent.click(screen.getByRole('button', { name: 'Beverages' }));
    await waitFor(() => expect(location().search).toBe(`?category=${ID.beverages}`));
    expect(screen.getByRole('button', { name: 'Soft drinks' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Beverages' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await waitFor(() =>
      expect(
        spy.mock.calls.some(
          ([params]) => (params as URLSearchParams).get('categoryId') === ID.beverages,
        ),
      ).toBe(true),
    );

    await userEvent.click(screen.getByRole('button', { name: 'All' }));
    await waitFor(() => expect(location().search).toBe(''));
  });

  it('says so when nothing matches and clears the filters', async () => {
    signIn();
    use(
      http.get(api('/portal/catalogue'), ({ request }) =>
        HttpResponse.json(page(new URL(request.url).searchParams.get('q') ? [] : [cola()])),
      ),
      withCategories(),
    );
    const { location } = await renderRoute('/catalogue?q=zzz');
    expect(await screen.findByText('No products found')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(await heading('Cola 250 ml')).toBeInTheDocument();
    expect(location().search).toBe('');
  });

  it('shows an empty catalogue message', async () => {
    signIn();
    use(catalogue([]), withCategories());
    await renderRoute('/catalogue');
    expect(await screen.findByText('No products yet')).toBeInTheDocument();
  });

  it('shows an error with a retry', async () => {
    signIn();
    let fail = true;
    use(
      http.get(api('/portal/catalogue'), () =>
        fail ? problem(503, 'SERVICE_UNAVAILABLE') : HttpResponse.json(page([cola()])),
      ),
      withCategories(),
    );
    await renderRoute('/catalogue');
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await heading('Cola 250 ml')).toBeInTheDocument();
  });

  it('loads more products with the cursor', async () => {
    signIn();
    const spy = vi.fn();
    use(
      http.get(api('/portal/catalogue'), ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor');
        spy(cursor);
        return HttpResponse.json(cursor ? page([juice()]) : page([cola()], 'next-1'));
      }),
      withCategories(),
    );
    await renderRoute('/catalogue');
    await heading('Cola 250 ml');
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await heading('Mango Juice 1 L')).toBeInTheDocument();
    expect(spy).toHaveBeenLastCalledWith('next-1');
  });

  it('adds a product to the server-side cart with the cart version', async () => {
    signIn();
    const put = vi.fn();
    use(
      catalogue([cola()]),
      withCategories(),
      send(
        'put',
        '/portal/cart',
        () => json(cartWith([cartLine({ quantity: 1 })], { version: 1 })),
        put,
      ),
    );
    await renderRoute('/catalogue');
    await heading('Cola 250 ml');

    await userEvent.click(screen.getByRole('button', { name: 'Add to cart: Cola 250 ml' }));

    await waitForCalls(put);
    const [body, request] = put.mock.calls[0] as [unknown, Request];
    expect(body).toEqual({ items: [{ productId: ID.cola, unitId: ID.colaPiece, quantity: 1 }] });
    expect(request.headers.get('If-Match')).toBe('"0"');
    expect(await screen.findByLabelText('Quantity: Cola 250 ml')).toHaveValue('1');
    expect(await screen.findByTestId('cart-badge')).toHaveTextContent('1');
  });

  it('changes the quantity with the stepper and by typing', async () => {
    signIn();
    const put = vi.fn();
    use(
      catalogue([cola()]),
      withCategories(),
      get('/portal/cart', cartWith([cartLine({ quantity: 2 })])),
      send(
        'put',
        '/portal/cart',
        (body) => {
          const quantity = (body as { items: { quantity: number }[] }).items[0]?.quantity ?? 0;
          return json(cartWith([cartLine({ quantity })], { version: 4 }));
        },
        put,
      ),
    );
    await renderRoute('/catalogue');
    await heading('Cola 250 ml');
    expect(await screen.findByLabelText('Quantity: Cola 250 ml')).toHaveValue('2');

    await userEvent.click(screen.getByRole('button', { name: 'More: Cola 250 ml' }));
    await waitFor(() => expect(screen.getByLabelText('Quantity: Cola 250 ml')).toHaveValue('3'));

    const input = screen.getByLabelText('Quantity: Cola 250 ml');
    await userEvent.clear(input);
    await userEvent.type(input, '12{Enter}');
    await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
    expect((put.mock.calls[1]?.[0] as { items: { quantity: number }[] }).items[0]?.quantity).toBe(
      12,
    );
  });

  it('lets the retailer pick another unit of the product and prices it', async () => {
    signIn();
    const put = vi.fn();
    use(
      catalogue([cola()]),
      withCategories(),
      send('put', '/portal/cart', () => json(emptyCart({ version: 1 })), put),
    );
    await renderRoute('/catalogue');
    await heading('Cola 250 ml');

    await userEvent.selectOptions(screen.getByLabelText('Sold by'), 'Case (= 24 Piece)');
    await userEvent.click(screen.getByRole('button', { name: 'Add to cart: Cola 250 ml' }));
    await waitForCalls(put);
    expect((put.mock.calls[0]?.[0] as { items: { unitId: string }[] }).items[0]?.unitId).toBe(
      ID.colaCase,
    );
  });

  it('does not allow adding a product that is out of stock', async () => {
    signIn();
    use(catalogue([cola({ availability: 'OUT' })]), withCategories());
    await renderRoute('/catalogue');
    await heading('Cola 250 ml');
    expect(screen.getByRole('button', { name: 'Add to cart: Cola 250 ml' })).toBeDisabled();
  });

  it('says so when a product has no price for this shop', async () => {
    signIn();
    use(
      catalogue([
        cola({
          units: [
            { id: ID.colaPiece, unitName: 'Piece', factorToBase: 1, isBase: true, price: null },
          ],
        }),
      ]),
      withCategories(),
    );
    await renderRoute('/catalogue');
    await heading('Cola 250 ml');
    expect(screen.getAllByText('Price not available').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Add to cart: Cola 250 ml' })).toBeDisabled();
  });

  it('disables adding while offline and says why', async () => {
    signIn();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    use(catalogue([cola()]), withCategories());
    await renderRoute('/catalogue');
    await heading('Cola 250 ml');
    expect(screen.getByRole('button', { name: 'Add to cart: Cola 250 ml' })).toBeDisabled();
    expect(screen.getByText('Connect to the internet to add items.')).toBeInTheDocument();
    expect(screen.getByText(/You're offline/)).toBeInTheDocument();
  });

  it('shows a "view cart" shortcut once the cart has items', async () => {
    signIn();
    use(
      catalogue([cola()]),
      withCategories(),
      get(
        '/portal/cart',
        cartWith([cartLine(), cartLine({ productId: 'x', unitId: 'y' })], { itemCount: 2 }),
      ),
    );
    await renderRoute('/catalogue');
    const link = await screen.findByRole('link', { name: 'View cart (2 items)' });
    expect(within(link).queryByText('2')).toBeNull();
    expect(link).toHaveAttribute('href', '/cart');
  });
});
