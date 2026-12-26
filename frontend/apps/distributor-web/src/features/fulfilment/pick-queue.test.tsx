import { authSession } from '@distributor/api-client';
import { api } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lookups, page, signInWith } from '../../../test/fixtures';
import { pickSummary, staffUser } from '../../../test/fulfilment-fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';

const WORKER = ['picking.perform', 'warehouses.read', 'routes.read'];

describe('Pick queue (FE-5.01)', () => {
  beforeEach(() => authSession.reset());

  it('shows the waiting tasks first and asks the API for the chosen tab', async () => {
    signInWith(WORKER);
    const requests: URL[] = [];
    server.use(
      ...lookups(),
      http.get(api('/pick-tasks'), ({ request }) => {
        const url = new URL(request.url);
        requests.push(url);
        return HttpResponse.json(
          url.searchParams.get('status') === 'IN_PROGRESS'
            ? page([
                pickSummary({
                  id: 'pt-2',
                  orderNo: 'SO-000130',
                  status: 'IN_PROGRESS',
                  linesRecorded: 1,
                  assigneeId: 'u-2',
                }),
              ])
            : page([
                pickSummary(),
                pickSummary({ id: 'pt-3', orderNo: 'SO-000131', retailerName: 'Cash Mart' }),
              ]),
        );
      }),
    );
    const { router } = await renderRoute('/pick-tasks');

    const table = await screen.findByRole('table', { name: 'Pick queue' });
    expect(await within(table).findByRole('link', { name: 'SO-000123' })).toHaveAttribute(
      'href',
      '/pick-tasks/pt-1',
    );
    expect(within(table).getByText('Cash Mart')).toBeInTheDocument();
    expect(within(table).getAllByText('Unassigned')).toHaveLength(2);
    expect(requests[0]?.searchParams.get('status')).toBe('PENDING');
    expect(screen.getByRole('tab', { name: 'Waiting', selected: true })).toBeInTheDocument();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Waiting',
      'Picking',
      'Packed',
    ]);

    await userEvent.click(screen.getByRole('tab', { name: 'Picking' }));
    await waitFor(() => expect(router.state.location.search).toContain('status=IN_PROGRESS'));
    const inProgress = await screen.findByRole('table', { name: 'Pick queue' });
    expect(await within(inProgress).findByText('SO-000130')).toBeInTheDocument();
    expect(within(inProgress).getByText('1 of 2 lines recorded')).toBeInTheDocument();
    expect(requests.at(-1)?.searchParams.get('status')).toBe('IN_PROGRESS');
    expect(requests.at(-1)?.searchParams.has('cursor')).toBe(false);
  });

  it('filters by mine, warehouse and route and drops the cursor', async () => {
    signInWith(WORKER);
    const requests: URL[] = [];
    server.use(
      ...lookups(),
      http.get(api('/pick-tasks'), ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json(page([pickSummary()], 'c2'));
      }),
    );
    await renderRoute('/pick-tasks');
    await screen.findByRole('table', { name: 'Pick queue' });

    await userEvent.selectOptions(screen.getByLabelText('Assigned to'), 'Mine');
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('assigneeId')).toBe('me'));
    await userEvent.selectOptions(await screen.findByLabelText('Warehouse'), 'Dhaka Central');
    await userEvent.selectOptions(await screen.findByLabelText('Route'), 'Mirpur');
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('routeId')).toBe('route-1'));
    const last = requests.at(-1);
    expect(last?.searchParams.get('warehouseId')).toBe('wh-1');
    expect(last?.searchParams.get('assigneeId')).toBe('me');
    expect(last?.searchParams.get('status')).toBe('PENDING');
    expect(last?.searchParams.has('cursor')).toBe(false);
  });

  it('loads the next page with the cursor and shows empty tabs in words', async () => {
    signInWith(WORKER);
    const requests: URL[] = [];
    server.use(
      ...lookups(),
      http.get(api('/pick-tasks'), ({ request }) => {
        const url = new URL(request.url);
        requests.push(url);
        if (url.searchParams.get('status') === 'COMPLETED') return HttpResponse.json(page([]));
        return url.searchParams.get('cursor') === 'c2'
          ? HttpResponse.json(page([pickSummary({ id: 'pt-9', orderNo: 'SO-000199' })]))
          : HttpResponse.json(page([pickSummary()], 'c2'));
      }),
    );
    await renderRoute('/pick-tasks');
    const table = await screen.findByRole('table', { name: 'Pick queue' });
    await within(table).findByText('SO-000123');

    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await within(table).findByText('SO-000199')).toBeInTheDocument();
    expect(requests.at(-1)?.searchParams.get('cursor')).toBe('c2');

    await userEvent.click(screen.getByRole('tab', { name: 'Packed' }));
    expect(await screen.findByText('No packed tasks yet')).toBeInTheDocument();
  });

  it('assigns a task to an active user with picking.assign', async () => {
    signInWith([...WORKER, 'picking.assign', 'users.read']);
    const assigned = vi.fn();
    const userRequests: URL[] = [];
    server.use(
      ...lookups(),
      http.get(api('/pick-tasks'), () => HttpResponse.json(page([pickSummary()]))),
      http.get(api('/users'), ({ request }) => {
        userRequests.push(new URL(request.url));
        return HttpResponse.json(
          page([staffUser('u-1', 'Salma Akter'), staffUser('u-2', 'Rafiq Mia')]),
        );
      }),
      http.put(api('/pick-tasks/pt-1/assignee'), async ({ request }) => {
        assigned(await request.json());
        return HttpResponse.json({ ...pickSummary({ assigneeId: 'u-2' }), lines: [] });
      }),
    );
    await renderRoute('/pick-tasks');

    await userEvent.click(await screen.findByRole('button', { name: 'Actions for SO-000123' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Assign' }));
    const dialog = await screen.findByRole('dialog', { name: 'Assign SO-000123' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Assign' }));
    expect(await within(dialog).findByText('This field is required.')).toBeInTheDocument();
    expect(assigned).not.toHaveBeenCalled();

    await within(dialog).findByRole('option', { name: 'Rafiq Mia' });
    await userEvent.selectOptions(within(dialog).getByLabelText('Person'), 'Rafiq Mia');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(assigned).toHaveBeenCalledWith({ userId: 'u-2' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(userRequests.some((url) => url.searchParams.getAll('status').join() === 'ACTIVE')).toBe(
      true,
    );
  });

  it('offers no assign action without picking.assign', async () => {
    signInWith(WORKER);
    server.use(
      ...lookups(),
      http.get(api('/pick-tasks'), () => HttpResponse.json(page([pickSummary()]))),
    );
    await renderRoute('/pick-tasks');

    await userEvent.click(await screen.findByRole('button', { name: 'Actions for SO-000123' }));
    expect(await screen.findByRole('menuitem', { name: 'Open' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Assign' })).not.toBeInTheDocument();
  });
});

describe('Warehouse navigation and route guards (FE-5.01, FE-5.03)', () => {
  beforeEach(() => authSession.reset());

  it('shows the warehouse entries the permissions allow', async () => {
    signInWith(['picking.perform', 'trips.read']);
    await renderRoute('/');

    const nav = (await screen.findAllByRole('navigation', { name: 'Main' }))[0]!;
    expect(within(nav).getByText('Warehouse', { selector: 'p, h2, span' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Pick queue' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Trips' })).toBeInTheDocument();
  });

  it('hides the whole group without picking or trip permissions', async () => {
    signInWith(['catalogue.read']);
    await renderRoute('/');

    const nav = (await screen.findAllByRole('navigation', { name: 'Main' }))[0]!;
    expect(within(nav).queryByRole('link', { name: 'Pick queue' })).not.toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: 'Trips' })).not.toBeInTheDocument();
  });

  it('shows the permission-denied page for direct URLs', async () => {
    signInWith(['trips.read']);
    await renderRoute('/pick-tasks');
    expect(await screen.findByText("You don't have access to this page")).toBeInTheDocument();
  });
});
