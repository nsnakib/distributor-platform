import { authSession } from '@distributor/api-client';
import { api, meFixture, sessionFixture } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { renderRoute } from '../../test/render';
import { server } from '../../test/setup';

const emptyUsers = () => HttpResponse.json({ items: [], nextCursor: null });

describe('Permission hook and route guards (FE-1.03)', () => {
  beforeEach(() => authSession.reset());

  it('sends anonymous users to the login page with ?next=', async () => {
    await authSession.restore();
    const { router } = await renderRoute('/settings/users?status=ACTIVE');

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(router.state.location.search).toBe(
      `?next=${encodeURIComponent('/settings/users?status=ACTIVE')}`,
    );
  });

  it('shows the permission-denied state for a direct URL and hides the nav item', async () => {
    authSession.setSession(sessionFixture());
    server.use(
      http.get(api('/me'), () =>
        HttpResponse.json(meFixture({ roles: ['SALES_REP'], permissions: ['orders.read'] })),
      ),
    );
    await renderRoute('/settings/users');

    expect(await screen.findByText("You don't have access to this page")).toBeInTheDocument();
    const nav = screen.getAllByRole('navigation', { name: 'Main' })[0]!;
    expect(within(nav).queryByRole('link', { name: 'Users' })).not.toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'My account' })).toBeInTheDocument();
  });

  it('lets users.read view users but hides management actions without users.manage', async () => {
    authSession.setSession(sessionFixture());
    server.use(
      http.get(api('/me'), () =>
        HttpResponse.json(meFixture({ roles: ['WAREHOUSE_MANAGER'], permissions: ['users.read'] })),
      ),
      http.get(api('/users'), emptyUsers),
    );
    await renderRoute('/settings/users');

    expect(await screen.findByRole('heading', { name: 'Users' })).toBeInTheDocument();
    expect(
      await screen.findByText('No users yet. Invite your team to get started.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Invite user' })).not.toBeInTheDocument();
  });

  it('shows management actions with users.manage', async () => {
    authSession.setSession(sessionFixture());
    server.use(
      http.get(api('/me'), () => HttpResponse.json(meFixture())),
      http.get(api('/users'), emptyUsers),
    );
    await renderRoute('/settings/users');

    expect(await screen.findByRole('button', { name: 'Invite user' })).toBeInTheDocument();
  });
});
