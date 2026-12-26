import { authSession } from '@distributor/api-client';
import { api } from '@distributor/api-client/testing';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lookups, page, retailer, route, signInWith } from '../../../test/fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';

const rep = (id: string, displayName: string) => ({
  id,
  displayName,
  email: `${id}@example.com`,
  loginMethod: 'EMAIL_PASSWORD',
  status: 'ACTIVE',
  roles: ['SALES_REP'],
  createdAt: '2026-12-01T08:00:00Z',
  version: 1,
});

describe('Route sales representative assignment (FE-2.03)', () => {
  beforeEach(() => authSession.reset());

  const handlers = () => [
    ...lookups(),
    http.get(api('/routes/route-1'), () => HttpResponse.json(route())),
    http.get(api('/routes/route-1/assignments'), () =>
      HttpResponse.json({
        items: [{ userId: 'u-1', displayName: 'Salma Akter', validFrom: '2026-12-01' }],
      }),
    ),
    http.get(api('/users'), () =>
      HttpResponse.json(page([rep('u-1', 'Salma Akter'), rep('u-2', 'Karim Hossain')])),
    ),
    http.get(api('/retailers'), () => HttpResponse.json(page([retailer()]))),
  ];

  it('replaces the assignment with the chosen representatives', async () => {
    signInWith(['routes.read', 'routes.manage', 'users.read', 'warehouses.read', 'retailers.read']);
    const put = vi.fn();
    server.use(
      ...handlers(),
      http.put(api('/routes/route-1/assignments'), async ({ request }) => {
        put(await request.json());
        return HttpResponse.json({ items: [] });
      }),
    );
    await renderRoute('/master/routes/route-1');

    expect(await screen.findByRole('checkbox', { name: /Salma Akter/ })).toBeChecked();
    await userEvent.click(screen.getByRole('checkbox', { name: /Karim Hossain/ }));
    const save = screen.getAllByRole('button', { name: 'Save' }).at(-1)!;
    await userEvent.click(save);

    await waitFor(() => expect(put).toHaveBeenCalledWith({ userIds: ['u-1', 'u-2'] }));
    expect(await screen.findByText('Assignments saved.')).toBeInTheDocument();
    // Retailers on the route are listed for context.
    expect(screen.getByRole('link', { name: 'Rahman General Store' })).toBeInTheDocument();
  });

  it('lists the assigned representatives read-only without routes.manage', async () => {
    signInWith(['routes.read']);
    server.use(...handlers());
    await renderRoute('/master/routes/route-1');

    expect(await screen.findByText('Salma Akter')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /Karim/ })).not.toBeInTheDocument();
  });
});
