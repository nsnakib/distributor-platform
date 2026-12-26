import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lookups, page, product, signInWith } from '../../../test/fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';

const MANAGE = ['catalogue.read', 'catalogue.manage', 'settings.read'];

describe('Products screen (FE-2.03)', () => {
  beforeEach(() => authSession.reset());

  it('lists products with category names and loads the next page with the cursor', async () => {
    signInWith(MANAGE);
    const requests: URL[] = [];
    server.use(
      ...lookups(),
      http.get(api('/products'), ({ request }) => {
        const url = new URL(request.url);
        requests.push(url);
        return url.searchParams.get('cursor') === 'c2'
          ? HttpResponse.json(page([product({ id: 'prod-2', sku: 'JUICE-1L', name: 'Juice 1 l' })]))
          : HttpResponse.json(page([product()], 'c2'));
      }),
    );
    await renderRoute('/master/products');

    const table = await screen.findByRole('table', { name: 'Products' });
    expect(await within(table).findByText('Cola 250 ml')).toBeInTheDocument();
    expect(await within(table).findAllByText('Beverages')).not.toHaveLength(0);
    expect(requests[0]?.searchParams.get('limit')).toBe('50');
    expect(requests[0]?.searchParams.get('sort')).toBe('name');

    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await within(table).findByText('Juice 1 l')).toBeInTheDocument();
    expect(within(table).getByText('Cola 250 ml')).toBeInTheDocument();
    expect(requests[1]?.searchParams.get('cursor')).toBe('c2');
  });

  it('puts the search in the URL and starts again from the first page', async () => {
    signInWith(MANAGE);
    const requests: URL[] = [];
    server.use(
      ...lookups(),
      http.get(api('/products'), ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json(page([product()]));
      }),
    );
    const { router } = await renderRoute('/master/products');
    await screen.findByText('Cola 250 ml');

    await userEvent.type(screen.getByRole('searchbox'), 'cola{Enter}');

    await waitFor(() => expect(router.state.location.search).toContain('q=cola'));
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('q')).toBe('cola'));
    expect(requests.at(-1)?.searchParams.has('cursor')).toBe(false);
  });

  it('creates a product with the entered fields and opens it', async () => {
    signInWith(MANAGE);
    const created = vi.fn();
    server.use(
      ...lookups(),
      http.post(api('/products'), async ({ request }) => {
        created(await request.json());
        return HttpResponse.json(
          product({ id: 'prod-9', sku: 'TEA-100', name: 'Tea 100 g', version: 1 }),
          {
            status: 201,
            headers: { ETag: '"1"' },
          },
        );
      }),
      http.get(api('/products/prod-9'), () =>
        HttpResponse.json(product({ id: 'prod-9', sku: 'TEA-100', name: 'Tea 100 g', version: 1 })),
      ),
    );
    const { router } = await renderRoute('/master/products/new');

    await userEvent.type(await screen.findByLabelText('SKU'), 'TEA-100');
    await userEvent.type(screen.getByLabelText('Name'), 'Tea 100 g');
    await userEvent.selectOptions(await screen.findByLabelText('Category'), 'Beverages');
    await userEvent.selectOptions(
      await screen.findByLabelText('Tax category'),
      'STANDARD · Standard VAT',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Create product' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/master/products/prod-9'));
    expect(created).toHaveBeenCalledWith({
      sku: 'TEA-100',
      name: 'Tea 100 g',
      categoryId: 'cat-1',
      baseUnit: 'PCS',
      taxCategory: 'STANDARD',
    });
  });

  it('validates before calling the API and maps a duplicate SKU to the field', async () => {
    signInWith(MANAGE);
    const post = vi.fn(() => problem(409, 'CONFLICT_DUPLICATE', { data: { field: 'sku' } }));
    server.use(...lookups(), http.post(api('/products'), post));
    await renderRoute('/master/products/new');

    await userEvent.click(await screen.findByRole('button', { name: 'Create product' }));
    expect((await screen.findAllByText('This field is required.')).length).toBeGreaterThan(0);
    expect(post).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText('SKU'), 'COLA-250');
    await userEvent.type(screen.getByLabelText('Name'), 'Cola');
    await userEvent.selectOptions(await screen.findByLabelText('Category'), 'Beverages');
    await userEvent.selectOptions(
      await screen.findByLabelText('Tax category'),
      'STANDARD · Standard VAT',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Create product' }));

    const field = screen.getByLabelText('SKU');
    await waitFor(() => expect(field).toBeInvalid());
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('edits a product sending only the changed fields with If-Match', async () => {
    signInWith(MANAGE);
    const patch = vi.fn();
    server.use(
      ...lookups(),
      http.get(api('/products/prod-1'), () => HttpResponse.json(product())),
      http.patch(api('/products/prod-1'), async ({ request }) => {
        patch({ body: await request.json(), ifMatch: request.headers.get('If-Match') });
        return HttpResponse.json(product({ name: 'Cola 300 ml', version: 4 }));
      }),
    );
    await renderRoute('/master/products/prod-1');

    const name = await screen.findByLabelText('Name');
    expect(name).toHaveValue('Cola 250 ml');
    await userEvent.clear(name);
    await userEvent.type(name, 'Cola 300 ml');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(patch).toHaveBeenCalled());
    expect(patch).toHaveBeenCalledWith({ body: { name: 'Cola 300 ml' }, ifMatch: '"3"' });
  });

  it('shows the units and adds a unit', async () => {
    signInWith(MANAGE);
    const created = vi.fn();
    server.use(
      ...lookups(),
      http.get(api('/products/prod-1'), () => HttpResponse.json(product())),
      http.post(api('/products/prod-1/units'), async ({ request }) => {
        created(await request.json());
        return HttpResponse.json(product().units?.[1], { status: 201 });
      }),
    );
    await renderRoute('/master/products/prod-1');

    expect(await screen.findByText('1 CASE = 24 PCS')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add unit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a unit' });
    await userEvent.type(within(dialog).getByLabelText('Unit name'), 'BOX');
    await userEvent.type(within(dialog).getByLabelText('Quantity in PCS'), '6');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add unit' }));

    await waitFor(() => expect(created).toHaveBeenCalledWith({ unitName: 'BOX', factorToBase: 6 }));
  });

  it('archives after confirming and explains when the API refuses', async () => {
    signInWith(MANAGE);
    server.use(
      ...lookups(),
      http.get(api('/products/prod-1'), () => HttpResponse.json(product())),
      http.post(api('/products/prod-1/archive'), () => problem(409, 'CATEGORY_IN_USE')),
    );
    await renderRoute('/master/products/prod-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Archive' }));
    const dialog = await screen.findByRole('dialog', { name: 'Archive Cola 250 ml?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));

    expect(await screen.findByText("This can't be archived")).toBeInTheDocument();
  });

  it('is read-only with catalogue.read only: no create button and a disabled form', async () => {
    signInWith(['catalogue.read']);
    server.use(
      ...lookups(),
      http.get(api('/products'), () => HttpResponse.json(page([product()]))),
      http.get(api('/products/prod-1'), () => HttpResponse.json(product())),
    );
    const { router } = await renderRoute('/master/products');
    await screen.findByText('Cola 250 ml');
    expect(screen.queryByRole('link', { name: 'New product' })).not.toBeInTheDocument();

    await router.navigate('/master/products/prod-1');
    expect(await screen.findByLabelText('Name')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add unit' })).not.toBeInTheDocument();
  });

  it('shows the permission-denied page without catalogue.read', async () => {
    signInWith(['retailers.read']);
    await renderRoute('/master/products');
    expect(await screen.findByText("You don't have access to this page")).toBeInTheDocument();
  });
});
