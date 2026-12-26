import { authSession } from '@distributor/api-client';
import { api } from '@distributor/api-client/testing';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { cartLine, cartWith, page, signIn } from '../test/fixtures';
import { get, use } from '../test/helpers';
import { renderRoute } from '../test/render';

const challengeFixture = () => ({
  challengeId: '0193e0c0-0000-7000-8000-000000000001',
  expiresAt: new Date(Date.now() + 300_000).toISOString(),
  resendAvailableAt: new Date(Date.now() + 60_000).toISOString(),
});

beforeEach(() => authSession.reset());

/** FE-9.01: keyboard operation, focus handling and live regions of the portal. */
describe('Keyboard and screen reader behaviour of the portal', () => {
  it('the skip link is the first stop and targets a focusable main region', async () => {
    signIn();
    use(get('/portal/orders', page([])));
    await renderRoute('/orders');
    await screen.findByRole('heading', { level: 1 });
    await userEvent.tab();
    const skip = screen.getByRole('link', { name: 'Skip to main content' });
    expect(skip).toHaveFocus();
    expect(skip).toHaveAttribute('href', '#main');
    expect(screen.getByRole('main')).toHaveAttribute('tabindex', '-1');
  });

  it('a confirm dialog traps focus, Escape closes it and focus returns to the button', async () => {
    signIn();
    use(get('/portal/cart', cartWith([cartLine()])));
    await renderRoute('/cart');
    const trigger = await screen.findByRole('button', { name: 'Empty the cart' });
    trigger.focus();
    await userEvent.keyboard('{Enter}');
    const dialog = await screen.findByRole('alertdialog', { name: 'Empty the cart?' });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    for (let step = 0; step < 6; step += 1) {
      await userEvent.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('after a navigation focus moves to main and the title follows the heading', async () => {
    signIn();
    use(get('/portal/orders', page([])), get('/portal/cart', cartWith([cartLine()])));
    await renderRoute('/cart');
    await screen.findByRole('heading', { level: 1, name: 'Your cart' });
    expect(document.title).toBe('Your cart | Shop');

    await userEvent.click(
      within(screen.getByRole('navigation')).getByRole('link', { name: /Orders/ }),
    );
    await screen.findByRole('heading', { level: 1, name: 'Orders' });
    await waitFor(() => expect(screen.getByRole('main')).toHaveFocus());
    expect(document.title).toBe('Orders | Shop');
  });

  it('a failed form submit puts focus on the first invalid field, which names its error', async () => {
    signIn();
    await renderRoute('/payments/new');
    const amount = await screen.findByLabelText('Amount paid');
    await userEvent.click(screen.getByRole('button', { name: /^(Send|Submit)/ }));
    await waitFor(() => expect(amount).toHaveFocus());
    expect(amount).toHaveAttribute('aria-invalid', 'true');
    const described = amount.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(described.split(' ').at(-1) ?? '')).toHaveTextContent(/amount/i);
  });

  it('keeps the code field focused on the verify screen (the announcer does not steal focus)', async () => {
    await authSession.restore();
    use(
      http.post(api('/portal/auth/otp/request'), () =>
        HttpResponse.json(challengeFixture(), { status: 202 }),
      ),
    );
    await renderRoute('/login');
    await userEvent.type(await screen.findByLabelText('Phone number'), '+8801711000000');
    await userEvent.click(screen.getByRole('button', { name: 'Send code' }));
    const code = await screen.findByLabelText('6-digit code');
    await waitFor(() => expect(code).toHaveFocus());
  });

  it('toasts are announced in a polite live region with translated names', async () => {
    signIn();
    use(get('/portal/orders', page([])));
    await renderRoute('/orders');
    await screen.findByRole('heading', { level: 1 });
    act(() => {
      new BroadcastChannel('dp-auth').postMessage({ type: 'signed-out', reason: 'remote-logout' });
    });
    const region = await screen.findByRole('region', { name: /^Messages/ });
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(await within(region).findByText('You signed out in another tab.')).toBeInTheDocument();
  });
});
