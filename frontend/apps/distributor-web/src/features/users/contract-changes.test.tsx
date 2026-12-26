import { authSession } from '@distributor/api-client';
import { api } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lookups, page, signInWith, warehouse } from '../../../test/fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';

/**
 * Sprint 2 contract changes (the invitation preview now being a POST with the token in the body and
 * `GET /portal/me` are tested next to their screens).
 */
const user = {
  id: 'user-1',
  displayName: 'Salma Akter',
  email: 'salma@example.com',
  loginMethod: 'EMAIL_PASSWORD',
  status: 'ACTIVE',
  roles: ['SALES_REP'],
  createdAt: '2026-12-01T08:00:00Z',
  version: 2,
} as const;

describe('listUsers: status is an array and role is a staff role', () => {
  beforeEach(() => authSession.reset());

  it('sends status as a repeated query parameter and the role as chosen', async () => {
    signInWith(['users.read']);
    const urls: URL[] = [];
    server.use(
      http.get(api('/users'), ({ request }) => {
        urls.push(new URL(request.url));
        return HttpResponse.json(page([user]));
      }),
    );
    await renderRoute('/settings/users');
    await screen.findByText('Salma Akter');

    await userEvent.selectOptions(screen.getByLabelText('Status'), 'Active');
    await userEvent.selectOptions(screen.getByLabelText('Role'), 'Sales representative');

    await waitFor(() => expect(urls.at(-1)?.searchParams.get('role')).toBe('SALES_REP'));
    expect(urls.at(-1)?.searchParams.getAll('status')).toEqual(['ACTIVE']);
    expect(urls[0]?.searchParams.has('status')).toBe(false);
  });

  it('reads the role list from the named RoleList response', async () => {
    signInWith(['users.read']);
    server.use(
      http.get(api('/roles'), () =>
        HttpResponse.json({
          items: [
            { code: 'OWNER', permissions: ['users.read', 'users.manage'] },
            { code: 'SALES_REP', permissions: ['users.read'] },
          ],
        }),
      ),
    );
    await renderRoute('/settings/roles');

    const table = await screen.findByRole('table', { name: 'Roles and permissions' });
    expect(within(table).getByRole('columnheader', { name: 'Owner' })).toBeInTheDocument();
    expect(
      within(table).getByRole('columnheader', { name: 'Sales representative' }),
    ).toBeInTheDocument();
    expect(within(table).getByRole('rowheader', { name: 'users.manage' })).toBeInTheDocument();
  });
});

describe('User warehouses (GET/PUT /users/{id}/warehouses)', () => {
  beforeEach(() => authSession.reset());

  const handlers = (assigned: string[]) => [
    http.get(api('/users/user-1'), () => HttpResponse.json(user)),
    http.get(api('/users/user-1/warehouses'), () => HttpResponse.json({ warehouseIds: assigned })),
    ...lookups({
      warehouses: [
        warehouse(),
        warehouse({ id: 'wh-2', code: 'CTG', name: 'Chattogram Depot' }),
        warehouse({ id: 'wh-3', code: 'OLD', name: 'Closed Depot', status: 'ARCHIVED' }),
      ],
    }),
  ];

  it('shows the assigned warehouses and saves the new selection', async () => {
    signInWith(['users.read', 'users.manage', 'warehouses.read']);
    const put = vi.fn();
    server.use(
      ...handlers(['wh-1']),
      http.put(api('/users/user-1/warehouses'), async ({ request }) => {
        const body = (await request.json()) as { warehouseIds: string[] };
        put(body);
        return HttpResponse.json(body);
      }),
    );
    await renderRoute('/settings/users/user-1');

    const dhaka = await screen.findByRole('checkbox', { name: /Dhaka Central/ });
    expect(dhaka).toBeChecked();
    const ctg = screen.getByRole('checkbox', { name: /Chattogram Depot/ });
    expect(ctg).not.toBeChecked();
    // Archived warehouses that are not assigned are not offered.
    expect(screen.queryByRole('checkbox', { name: /Closed Depot/ })).not.toBeInTheDocument();

    // The warehouses card comes after the profile and roles cards: its Save button is the last one.
    const save = screen.getAllByRole('button', { name: 'Save' }).at(-1)!;
    expect(save).toBeDisabled();
    await userEvent.click(ctg);
    await userEvent.click(save);

    await waitFor(() => expect(put).toHaveBeenCalledWith({ warehouseIds: ['wh-1', 'wh-2'] }));
    expect(await screen.findByText('Warehouses saved.')).toBeInTheDocument();
  });

  it('is read-only for users.read without users.manage', async () => {
    signInWith(['users.read', 'warehouses.read']);
    server.use(...handlers(['wh-2']));
    await renderRoute('/settings/users/user-1');

    expect(await screen.findByRole('checkbox', { name: /Chattogram Depot/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Chattogram Depot/ })).toBeDisabled();
  });

  it('shows only a count when the viewer cannot list warehouses', async () => {
    signInWith(['users.read', 'users.manage']);
    server.use(
      http.get(api('/users/user-1'), () => HttpResponse.json(user)),
      http.get(api('/users/user-1/warehouses'), () =>
        HttpResponse.json({ warehouseIds: ['wh-1', 'wh-2'] }),
      ),
    );
    await renderRoute('/settings/users/user-1');

    expect(await screen.findByText(/2 warehouses assigned\./)).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /Dhaka Central/ })).not.toBeInTheDocument();
  });
});
