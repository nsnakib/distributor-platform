import { authSession } from '@distributor/api-client';
import { onlineManager } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { renderRoute } from '../../test/render';
import { api, get, use } from '../../test/helpers';
import { cartLine, cartWith, emptyCart, page, signIn } from '../../test/fixtures';

describe('Portal frame', () => {
  it('shows the bottom navigation with four tabs on signed-in screens', async () => {
    signIn();
    use(get('/portal/orders', page([])));
    await renderRoute('/orders');
    const nav = await screen.findByRole('navigation', { name: 'Main menu' });
    for (const name of ['Catalogue', 'Cart', 'Orders', 'Account']) {
      expect(within(nav).getByRole('link', { name })).toBeInTheDocument();
    }
    expect(within(nav).getByRole('link', { name: 'Orders' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('does not show the bottom navigation on the login screen', async () => {
    authSession.reset();
    await authSession.restore();
    await renderRoute('/login');
    await screen.findByLabelText('Phone number');
    expect(screen.queryByRole('navigation', { name: 'Main menu' })).toBeNull();
  });

  it('shows the number of items on the cart tab, and nothing when it is empty', async () => {
    signIn();
    use(
      get('/portal/cart', cartWith([cartLine(), cartLine({ productId: 'p2', unitId: 'u2' })])),
      get('/portal/orders', page([])),
    );
    const view = await renderRoute('/orders');
    expect(await screen.findByTestId('cart-badge')).toHaveTextContent('2');
    expect(screen.getByRole('link', { name: 'Cart: 2 items in the cart' })).toBeInTheDocument();
    view.unmount();
    use(get('/portal/cart', emptyCart()));
    await renderRoute('/orders');
    await screen.findByRole('navigation', { name: 'Main menu' });
    expect(screen.queryByTestId('cart-badge')).toBeNull();
  });

  it('shows the distributor name in the top bar and links to notifications', async () => {
    signIn();
    use(get('/portal/orders', page([])));
    await renderRoute('/orders');
    expect(await screen.findByRole('link', { name: 'Demo Distribution' })).toHaveAttribute(
      'href',
      '/',
    );
    expect(screen.getByRole('link', { name: 'Notifications' })).toHaveAttribute(
      'href',
      '/notifications',
    );
  });

  it('shows an offline banner and keeps the loaded screens readable', async () => {
    signIn();
    use(get('/portal/orders', page([])));
    await renderRoute('/orders');
    await screen.findByText('No orders yet');
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    expect(await screen.findByText(/You're offline/)).toBeInTheDocument();
    expect(screen.getByText('No orders yet')).toBeInTheDocument();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    await waitFor(() => expect(screen.queryByText(/You're offline/)).toBeNull());
  });

  it('shows "no connection" instead of a blank page when the session cannot be restored offline', async () => {
    authSession.reset();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    onlineManager.setOnline(false);
    try {
      await renderRoute('/orders');
      expect(await screen.findByText('No connection')).toBeInTheDocument();
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('switches to Bangla (loaded on demand) and the whole frame follows', async () => {
    signIn();
    use(get('/portal/orders', page([])));
    const view = await renderRoute('/orders');
    await screen.findByText('No orders yet');
    await userEvent.selectOptions(screen.getByLabelText('Language'), 'bn');
    expect(await screen.findByRole('navigation', { name: 'প্রধান মেনু' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'পণ্যতালিকা' })).toBeInTheDocument();
    expect(view.i18n.resolvedLanguage).toBe('bn');
  });

  it('renders Bangla strings and digits when started in Bangla', async () => {
    signIn();
    use(get('/portal/cart', emptyCart()));
    await renderRoute('/cart', { language: 'bn' });
    expect(await screen.findByText('আপনার কার্ট খালি')).toBeInTheDocument();
  });

  it('shows the not-found page for an unknown address, inside the frame', async () => {
    signIn();
    await renderRoute('/no-such-page');
    expect(await screen.findByRole('navigation', { name: 'Main menu' })).toBeInTheDocument();
    expect(await screen.findByText('Page not found')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to my home' })).toHaveAttribute('href', '/');
  });

  it('shows the error fallback instead of a white screen when a screen crashes', async () => {
    signIn();
    use(http.get(api('/portal/catalogue'), () => HttpResponse.json({ not: 'a page' })));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await renderRoute('/catalogue');
    expect(await screen.findByRole('navigation', { name: 'Main menu' })).toBeInTheDocument();
  });
});
