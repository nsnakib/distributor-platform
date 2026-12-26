import { authSession } from '@distributor/api-client';
import { screen } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { http } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderRoute } from '../test/render';
import { api, get, problem, use } from '../test/helpers';
import {
  accountFixture,
  cartLine,
  cartWith,
  cola,
  ID,
  juice,
  categories,
  orderDetail,
  orderSummary,
  page,
  signIn,
} from '../test/fixtures';

const violations = async (container: HTMLElement) =>
  (await axe(container, { rules: { 'color-contrast': { enabled: false } } })).violations.map(
    (violation) =>
      `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`,
  );

describe('Accessibility (axe)', () => {
  it('login screen', async () => {
    authSession.reset();
    await authSession.restore();
    const view = await renderRoute('/login');
    await screen.findByLabelText('Phone number');
    expect(await violations(view.container)).toEqual([]);
  });

  it('catalogue', async () => {
    signIn();
    use(
      get('/portal/catalogue', page([cola(), juice()])),
      get('/portal/catalogue/categories', categories()),
    );
    const view = await renderRoute('/catalogue');
    await screen.findByRole('heading', { name: 'Cola 250 ml' });
    expect(await violations(view.container)).toEqual([]);
  });

  it('cart', async () => {
    signIn();
    use(get('/portal/cart', cartWith([cartLine()])));
    const view = await renderRoute('/cart');
    await screen.findByRole('heading', { name: 'Cola 250 ml' });
    expect(await violations(view.container)).toEqual([]);
  });

  it('checkout', async () => {
    signIn();
    use(get('/portal/cart', cartWith([cartLine()])));
    const view = await renderRoute('/checkout');
    await screen.findByRole('button', { name: 'Place order' });
    expect(await violations(view.container)).toEqual([]);
  });

  it('orders and order detail', async () => {
    signIn();
    use(
      get('/portal/orders', page([orderSummary()])),
      get(`/portal/orders/${ID.order}`, orderDetail()),
    );
    const list = await renderRoute('/orders');
    await screen.findByText('SO-000101');
    expect(await violations(list.container)).toEqual([]);
    list.unmount();
    const detail = await renderRoute(`/orders/${ID.order}`);
    await screen.findByRole('heading', { name: 'SO-000101' });
    expect(await violations(detail.container)).toEqual([]);
  });

  it('account (balance shown) and payment form', async () => {
    signIn();
    use(get('/portal/account', accountFixture()));
    const account = await renderRoute('/account');
    await screen.findByTestId('balance');
    expect(await violations(account.container)).toEqual([]);
    account.unmount();
    const form = await renderRoute('/payments/new');
    await screen.findByLabelText('Amount paid');
    expect(await violations(form.container)).toEqual([]);
  });

  it('error state', async () => {
    signIn();
    use(http.get(api('/portal/orders'), () => problem(500, 'INTERNAL_ERROR')));
    const view = await renderRoute('/orders');
    await screen.findByRole('alert');
    expect(await violations(view.container)).toEqual([]);
  });
});
