import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { violations } from '../test/axe';
import { category, page, signInWith } from '../test/fixtures';
import { renderRoute } from '../test/render';
import { server } from '../test/setup';

/** FE-9.01. Every static (id-less) screen of the staff app with the permission it needs. */
const SCREENS: [path: string, permission: string][] = [
  ['/master/categories', 'catalogue.read'],
  ['/master/products', 'catalogue.read'],
  ['/master/warehouses', 'warehouses.read'],
  ['/master/routes', 'routes.read'],
  ['/master/retailers', 'retailers.read'],
  ['/master/price-lists', 'pricing.read'],
  ['/master/discount-rules', 'pricing.read'],
  ['/master/imports', 'imports.catalogue'],
  ['/stock', 'stock.read'],
  ['/stock/movements', 'stock.read'],
  ['/stock/adjustments', 'stock.read'],
  ['/stock/counts', 'stock.read'],
  ['/settings/users', 'users.read'],
  ['/settings/invitations', 'users.read'],
  ['/settings/roles', 'users.read'],
  ['/orders', 'orders.read'],
  ['/orders/review', 'orders.approve'],
  ['/pick-tasks', 'picking.perform'],
  ['/trips', 'trips.read'],
  ['/returns', 'orders.read'],
  ['/receivables/balances', 'receivables.read'],
  ['/payments', 'receivables.read'],
  ['/receivables/adjustments', 'receivables.read'],
  ['/audit-log', 'audit.read'],
  ['/discrepancies', 'discrepancies.read'],
];

const settled = () =>
  waitFor(() => {
    expect(document.querySelector('main .animate-pulse')).toBeNull();
  });

/** Every GET answers like this, except the user's own profile (set by `signInWith`). */
const everythingReturns = (respond: () => Response) => server.use(http.get(api('/*'), respond));

beforeEach(() => authSession.reset());

describe('Accessibility (axe) of the staff app', () => {
  it('sign-in screens', async () => {
    await authSession.restore(); // no refresh cookie: anonymous, no API call
    const login = await renderRoute('/login');
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(await violations()).toEqual([]);
    await userEvent.click(screen.getByRole('tab', { name: 'Phone' }));
    await screen.findByRole('textbox', { name: /phone/i });
    expect(await violations()).toEqual([]);
    login.unmount();
    await renderRoute('/forgot-password');
    await screen.findByRole('textbox', { name: 'Email' });
    expect(await violations()).toEqual([]);
  });

  it('home inside the app shell, with the title and landmarks', async () => {
    signInWith(['catalogue.read']);
    await renderRoute('/');
    await screen.findByRole('heading', { level: 1, name: /Welcome/ });
    expect(await violations()).toEqual([]);
    expect(document.title).toMatch(/^Welcome, .+ \| /);
  });

  it('a list with rows, and the dialog opened from it', async () => {
    signInWith(['catalogue.read', 'catalogue.manage']);
    server.use(http.get(api('/categories'), () => HttpResponse.json(page([category()]))));
    await renderRoute('/master/categories');
    await screen.findByText('Beverages');
    expect(await violations()).toEqual([]);
    await userEvent.click(await screen.findByRole('button', { name: 'New category' }));
    await screen.findByRole('dialog', { name: 'New category' });
    expect(await violations()).toEqual([]);
  });

  it('the account menu and the phone "More" sheet', async () => {
    signInWith([]);
    await renderRoute('/');
    await userEvent.click(await screen.findByRole('button', { name: /Rahim Uddin/ }));
    await screen.findByRole('menuitem', { name: 'Sign out' });
    expect(await violations()).toEqual([]);
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'More' }));
    await screen.findByRole('dialog', { name: 'More' });
    expect(await violations()).toEqual([]);
  });

  describe.each(SCREENS)('%s', (path, permission) => {
    it('has no violations when empty, with a heading and a title', async () => {
      everythingReturns(() => HttpResponse.json(page([])));
      signInWith([permission]);
      await renderRoute(path);
      await screen.findByRole('heading', { level: 1 });
      await settled();
      expect(await violations()).toEqual([]);
      expect(document.title).toMatch(/ \| /);
    });

    it('announces a server error and offers a retry', async () => {
      everythingReturns(() => problem(500, 'INTERNAL_ERROR'));
      signInWith([permission]);
      await renderRoute(path);
      const main = await screen.findByRole('main');
      const alert = await within(main).findByRole('alert');
      expect(within(alert).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
      expect(await violations()).toEqual([]);
    });

    it('announces a network failure (offline)', async () => {
      everythingReturns(() => HttpResponse.error());
      signInWith([permission]);
      await renderRoute(path);
      const main = await screen.findByRole('main');
      expect(await within(main).findByRole('alert')).toBeInTheDocument();
    });

    it('shows the permission-denied state without the permission', async () => {
      everythingReturns(() => HttpResponse.json(page([])));
      signInWith([]);
      await renderRoute(path);
      const main = await screen.findByRole('main');
      expect(
        await within(main).findByRole('heading', { name: "You don't have access to this page" }),
      ).toBeInTheDocument();
      expect(await violations()).toEqual([]);
    });
  });
});
