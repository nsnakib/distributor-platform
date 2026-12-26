import { authSession, type DiscountRule } from '@distributor/api-client';
import { api } from '@distributor/api-client/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lookups, page, product, signInWith } from '../../../test/fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';

const rule = {
  id: 'dr-1',
  name: 'Eid cola offer',
  type: 'PERCENT',
  priceListId: null,
  productId: 'prod-1',
  categoryId: null,
  percentBps: 750,
  flatAmountMinor: null,
  currency: null,
  buyQtyBase: null,
  freeQtyBase: null,
  minQtyBase: 0,
  validFrom: '2026-12-01',
  validTo: null,
  priority: 0,
  status: 'ACTIVE',
  createdAt: '2026-12-01T08:00:00Z',
  updatedAt: '2026-12-01T08:00:00Z',
  version: 2,
} as const;

const PERMISSIONS = ['pricing.read', 'pricing.manage', 'catalogue.read'];

describe('Discount rules (FE-2.03)', () => {
  beforeEach(() => authSession.reset());

  it('lists rules with a readable value and target', async () => {
    signInWith(PERMISSIONS);
    server.use(
      ...lookups(),
      http.get(api('/products/prod-1'), () => HttpResponse.json(product())),
      http.get(api('/discount-rules'), () =>
        HttpResponse.json(
          page([
            rule,
            {
              ...rule,
              id: 'dr-2',
              name: 'Case deal',
              type: 'BUY_X_GET_Y',
              percentBps: null,
              buyQtyBase: 24,
              freeQtyBase: 2,
            },
          ]),
        ),
      ),
    );
    await renderRoute('/master/discount-rules');

    const table = await screen.findByRole('table', { name: 'Discount rules' });
    expect(await within(table).findByText('7.5%')).toBeInTheDocument();
    expect(within(table).getByText('Buy 24, get 2 free')).toBeInTheDocument();
    expect((await within(table).findAllByText('Cola 250 ml')).length).toBeGreaterThan(0);
  });

  it('changes the fields with the type and keeps Buy X get Y to a product', async () => {
    signInWith(PERMISSIONS);
    server.use(...lookups());
    await renderRoute('/master/discount-rules/new');

    expect(await screen.findByLabelText('Percentage')).toBeInTheDocument();
    expect(screen.queryByLabelText('Amount off per unit')).not.toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Type'), 'Fixed amount off per unit');
    expect(screen.getByLabelText('Amount off per unit')).toBeInTheDocument();
    expect(screen.queryByLabelText('Percentage')).not.toBeInTheDocument();
    // Categories are a valid target for this type.
    expect(
      within(screen.getByLabelText('Target')).getByRole('option', { name: 'Category' }),
    ).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Type'), 'Buy X get Y free');
    expect(screen.getByLabelText('Buy quantity')).toBeInTheDocument();
    expect(screen.getByLabelText('Free quantity')).toBeInTheDocument();
    expect(
      within(screen.getByLabelText('Target')).queryByRole('option', { name: 'Category' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/works for one product only/)).toBeInTheDocument();
  });

  it('creates a percentage rule for a product with exact basis points', async () => {
    signInWith(PERMISSIONS);
    const created = vi.fn();
    server.use(
      ...lookups(),
      http.get(api('/products'), () => HttpResponse.json(page([product()]))),
      http.post(api('/discount-rules'), async ({ request }) => {
        created(await request.json());
        return HttpResponse.json(rule, { status: 201 });
      }),
      http.get(api('/discount-rules/dr-1'), () => HttpResponse.json(rule)),
      http.get(api('/products/prod-1'), () => HttpResponse.json(product())),
    );
    const { router } = await renderRoute('/master/discount-rules/new');

    await userEvent.type(await screen.findByLabelText('Name'), 'Eid cola offer');
    await userEvent.type(screen.getByRole('searchbox', { name: 'Product' }), 'cola');
    await userEvent.click(await screen.findByRole('button', { name: /Cola 250 ml/ }));
    await userEvent.type(screen.getByLabelText('Percentage'), '7.5');
    expect(screen.getByText(/7\.5% off Cola 250 ml, for all retailers\./)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Create rule' }));

    await waitFor(() => expect(created).toHaveBeenCalled());
    expect(created.mock.calls[0]?.[0]).toMatchObject({
      name: 'Eid cola offer',
      type: 'PERCENT',
      productId: 'prod-1',
      categoryId: null,
      percentBps: 750,
    });
    await waitFor(() => expect(router.state.location.pathname).toBe('/master/discount-rules/dr-1'));
  });

  it('locks the type when editing and sends only the changed field', async () => {
    signInWith(PERMISSIONS);
    const patch = vi.fn();
    server.use(
      ...lookups(),
      http.get(api('/products/prod-1'), () => HttpResponse.json(product())),
      http.get(api('/discount-rules/dr-1'), () => HttpResponse.json(rule)),
      http.patch(api('/discount-rules/dr-1'), async ({ request }) => {
        patch({ body: await request.json(), ifMatch: request.headers.get('If-Match') });
        return HttpResponse.json({ ...rule, percentBps: 1000, version: 3 });
      }),
    );
    await renderRoute('/master/discount-rules/dr-1');

    expect(await screen.findByLabelText('Type')).toBeDisabled();
    const percent = screen.getByLabelText('Percentage');
    expect(percent).toHaveValue('7.50');
    await userEvent.clear(percent);
    await userEvent.type(percent, '10');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(patch).toHaveBeenCalled());
    expect(patch).toHaveBeenCalledWith({ body: { percentBps: 1000 }, ifMatch: '"2"' });
  });
});

describe('Discount rule overlap warning', () => {
  beforeEach(() => authSession.reset());

  const rival: DiscountRule = {
    ...rule,
    id: 'dr-2',
    name: 'Case deal',
    percentBps: 1000,
    priority: 5,
  };

  it('warns, without blocking, when a new rule overlaps an active one and clears when the dates differ', async () => {
    signInWith(PERMISSIONS);
    server.use(
      ...lookups(),
      http.get(api('/products'), () => HttpResponse.json(page([product()]))),
      http.get(api('/discount-rules'), () => HttpResponse.json(page([rule]))),
    );
    await renderRoute('/master/discount-rules/new');

    await userEvent.type(await screen.findByRole('searchbox', { name: 'Product' }), 'cola');
    await userEvent.click(await screen.findByRole('button', { name: /Cola 250 ml/ }));
    fireEvent.change(screen.getByLabelText('Valid from'), { target: { value: '2026-12-10' } });

    const warning = await screen.findByText('Another active rule overlaps this one');
    const box = warning.closest<HTMLElement>('[role="status"]')!;
    expect(within(box).getByRole('link', { name: 'Eid cola offer' })).toHaveAttribute(
      'href',
      '/master/discount-rules/dr-1',
    );
    expect(box).toHaveTextContent('largest discount value wins');
    expect(box).toHaveTextContent('Priority breaks ties');
    expect(screen.getByRole('button', { name: 'Create rule' })).toBeEnabled();

    // Ends before the other rule starts: no overlap.
    fireEvent.change(screen.getByLabelText('Valid from'), { target: { value: '2026-01-01' } });
    fireEvent.change(screen.getByLabelText('Valid until'), { target: { value: '2026-11-30' } });
    await waitFor(() =>
      expect(screen.queryByText('Another active rule overlaps this one')).not.toBeInTheDocument(),
    );
  });

  it('does not count the rule being edited, but warns about another one for the same product', async () => {
    signInWith(PERMISSIONS);
    let rules: DiscountRule[] = [rule];
    let rulesRequests = 0;
    server.use(
      ...lookups(),
      http.get(api('/products/prod-1'), () => HttpResponse.json(product())),
      http.get(api('/discount-rules/dr-1'), () => HttpResponse.json(rule)),
      http.get(api('/discount-rules'), () => {
        rulesRequests += 1;
        return HttpResponse.json(page(rules));
      }),
    );
    const first = await renderRoute('/master/discount-rules/dr-1');
    expect(await screen.findByLabelText('Percentage')).toHaveValue('7.50');
    // The rules have loaded by now: the only active rule is this one.
    await waitFor(() => expect(rulesRequests).toBeGreaterThan(0));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText('Another active rule overlaps this one')).not.toBeInTheDocument();
    first.unmount();

    rules = [rule, rival, { ...rival, id: 'dr-3', name: 'Other list', priceListId: 'pl-1' }];
    await renderRoute('/master/discount-rules/dr-1');
    expect(await screen.findByText('Another active rule overlaps this one')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Case deal' })).toBeInTheDocument();
    // A rule for another price list is not a rival.
    expect(screen.queryByRole('link', { name: 'Other list' })).not.toBeInTheDocument();
  });

  it('marks overlapping active rules in the list', async () => {
    signInWith(PERMISSIONS);
    server.use(
      ...lookups(),
      http.get(api('/products/prod-1'), () => HttpResponse.json(product())),
      http.get(api('/discount-rules'), () =>
        HttpResponse.json(
          page([rule, rival, { ...rule, id: 'dr-4', name: 'Soda deal', productId: 'prod-2' }]),
        ),
      ),
    );
    await renderRoute('/master/discount-rules');

    const table = await screen.findByRole('table', { name: 'Discount rules' });
    const row = async (name: string) =>
      (await within(table).findByRole('link', { name })).closest('tr') as HTMLElement;
    expect(
      await within(await row('Eid cola offer')).findByText('Overlaps another rule'),
    ).toBeVisible();
    expect(within(await row('Case deal')).getByText('Overlaps another rule')).toBeVisible();
    expect(
      within(await row('Soda deal')).queryByText('Overlaps another rule'),
    ).not.toBeInTheDocument();
  });
});
