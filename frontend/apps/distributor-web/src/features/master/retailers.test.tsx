import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import type { RetailerPortalUser } from '@distributor/api-client';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lookups, page, priceList, retailer, signInWith } from '../../../test/fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';

const READ = ['retailers.read', 'routes.read', 'pricing.read'];

describe('Retailers list (FE-2.03)', () => {
  beforeEach(() => authSession.reset());

  it('shows route, price list and credit in plain words', async () => {
    signInWith(READ);
    server.use(
      ...lookups({ priceLists: [priceList({ id: 'pl-2', name: 'Wholesale', isDefault: false })] }),
      http.get(api('/retailers'), () =>
        HttpResponse.json(
          page([
            retailer(),
            retailer({
              id: 'ret-2',
              code: 'RT-0002',
              name: 'Cash Mart',
              creditLimitMinor: 0,
              priceListId: 'pl-2',
            }),
            retailer({
              id: 'ret-3',
              code: 'RT-0003',
              name: 'Open Account Ltd',
              creditLimitMinor: null,
            }),
          ]),
        ),
      ),
    );
    await renderRoute('/master/retailers');

    const table = await screen.findByRole('table', { name: 'Retailers' });
    const row = async (name: string) =>
      (await within(table).findByRole('link', { name })).closest('tr') as HTMLElement;
    expect(within(await row('Rahman General Store')).getByText(/5,000\.00/)).toBeInTheDocument();
    expect(within(await row('Rahman General Store')).getByText('Mirpur')).toBeInTheDocument();
    expect(within(await row('Cash Mart')).getByText('Cash only')).toBeInTheDocument();
    expect(within(await row('Cash Mart')).getByText('Wholesale')).toBeInTheDocument();
    expect(within(await row('Open Account Ltd')).getByText('No limit')).toBeInTheDocument();
    expect(
      within(await row('Open Account Ltd')).getByText('Default price list'),
    ).toBeInTheDocument();
  });

  it('filters by status, asks for archived rows only when needed and resets the cursor', async () => {
    signInWith(READ);
    const requests: URL[] = [];
    server.use(
      ...lookups(),
      http.get(api('/retailers'), ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json(page([retailer()], 'next-1'));
      }),
    );
    const { router } = await renderRoute('/master/retailers');
    await screen.findByText('Rahman General Store');
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(requests.some((u) => u.searchParams.has('cursor'))).toBe(true));

    await userEvent.selectOptions(screen.getByLabelText('Status'), 'Archived');

    await waitFor(() => expect(router.state.location.search).toContain('status=ARCHIVED'));
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('status')).toBe('ARCHIVED'));
    expect(requests.at(-1)?.searchParams.get('includeArchived')).toBe('true');
    expect(requests.at(-1)?.searchParams.has('cursor')).toBe(false);
  });

  it('shows an empty state and a retry on error', async () => {
    signInWith(READ);
    let fail = true;
    server.use(
      ...lookups(),
      http.get(api('/retailers'), () =>
        fail ? problem(500, 'INTERNAL_ERROR') : HttpResponse.json(page([])),
      ),
    );
    await renderRoute('/master/retailers');

    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('No retailers yet')).toBeInTheDocument();
  });

  it('hides create and import actions without the permissions', async () => {
    signInWith(READ);
    server.use(
      ...lookups(),
      http.get(api('/retailers'), () => HttpResponse.json(page([retailer()]))),
    );
    await renderRoute('/master/retailers');
    await screen.findByText('Rahman General Store');
    expect(screen.queryByRole('link', { name: 'New retailer' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Import retailers' })).not.toBeInTheDocument();
  });
});

describe('Retailer credit section is gated by retailers.credit.manage', () => {
  beforeEach(() => authSession.reset());

  const handlers = () => [
    ...lookups({
      priceLists: [priceList(), priceList({ id: 'pl-2', name: 'Wholesale', isDefault: false })],
    }),
    http.get(api('/retailers/ret-1'), () => HttpResponse.json(retailer())),
  ];

  it('is not rendered for a user who can manage retailers but not credit', async () => {
    signInWith([...READ, 'retailers.manage']);
    server.use(...handlers());
    await renderRoute('/master/retailers/ret-1');

    expect(await screen.findByLabelText('Shop name')).toBeEnabled();
    expect(screen.queryByText('Credit and pricing')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Credit limit')).not.toBeInTheDocument();
  });

  it('is shown with the permission and saves both values with the version', async () => {
    signInWith([...READ, 'retailers.manage', 'retailers.credit.manage']);
    const put = vi.fn();
    server.use(
      ...handlers(),
      http.put(api('/retailers/ret-1/credit'), async ({ request }) => {
        put({ body: await request.json(), ifMatch: request.headers.get('If-Match') });
        return HttpResponse.json(
          retailer({ creditLimitMinor: 750050, priceListId: 'pl-2', version: 3 }),
        );
      }),
    );
    await renderRoute('/master/retailers/ret-1');

    const limit = await screen.findByLabelText('Credit limit');
    expect(limit).toHaveValue('5000.00');
    await userEvent.clear(limit);
    await userEvent.type(limit, '7,500.50');
    await userEvent.selectOptions(screen.getByLabelText('Price list'), 'Wholesale');
    await userEvent.click(screen.getByRole('button', { name: 'Save credit and pricing' }));

    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(put).toHaveBeenCalledWith({
      body: { creditLimitMinor: 750050, priceListId: 'pl-2' },
      ifMatch: '"2"',
    });
  });

  it('rejects a limit with too many decimals before calling the API', async () => {
    signInWith([...READ, 'retailers.manage', 'retailers.credit.manage']);
    const put = vi.fn();
    server.use(...handlers(), http.put(api('/retailers/ret-1/credit'), put));
    await renderRoute('/master/retailers/ret-1');

    const limit = await screen.findByLabelText('Credit limit');
    await userEvent.clear(limit);
    await userEvent.type(limit, '10.005');
    await userEvent.click(screen.getByRole('button', { name: 'Save credit and pricing' }));

    expect(await screen.findByText('Enter an amount like 120.50.')).toBeInTheDocument();
    expect(put).not.toHaveBeenCalled();
  });

  it('sends null for "No credit limit"', async () => {
    signInWith([...READ, 'retailers.manage', 'retailers.credit.manage']);
    const put = vi.fn();
    server.use(
      ...handlers(),
      http.put(api('/retailers/ret-1/credit'), async ({ request }) => {
        put(await request.json());
        return HttpResponse.json(retailer({ creditLimitMinor: null, version: 3 }));
      }),
    );
    await renderRoute('/master/retailers/ret-1');

    await userEvent.click(await screen.findByRole('checkbox', { name: /No credit limit/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Save credit and pricing' }));

    await waitFor(() =>
      expect(put).toHaveBeenCalledWith({ creditLimitMinor: null, priceListId: null }),
    );
  });

  it('is read-only for a user with retailers.read only', async () => {
    signInWith(READ);
    server.use(...handlers());
    await renderRoute('/master/retailers/ret-1');

    expect(await screen.findByLabelText('Shop name')).toBeDisabled();
    expect(screen.queryByText('Credit and pricing')).not.toBeInTheDocument();
  });
});

describe('Retailer portal users', () => {
  beforeEach(() => authSession.reset());

  const portalUser = (overrides: Partial<RetailerPortalUser> = {}): RetailerPortalUser => ({
    id: 'pu-1',
    name: 'Karim Rahman',
    phone: '+8801711000001',
    status: 'ACTIVE',
    lastLoginAt: null,
    createdAt: '2026-12-01T08:00:00Z',
    ...overrides,
  });
  const USERS = [
    portalUser(),
    portalUser({ id: 'pu-2', name: 'Salma Begum', status: 'LOCKED' }),
    portalUser({ id: 'pu-3', name: 'Joy Das', phone: '+8801711000003', status: 'INVITED' }),
    portalUser({ id: 'pu-4', name: 'Old Hand', status: 'DISABLED' }),
  ];
  const MANAGE = [...READ, 'retailers.manage'];

  const handlers = (list: () => RetailerPortalUser[]) => [
    ...lookups(),
    http.get(api('/retailers/ret-1'), () => HttpResponse.json(retailer())),
    http.get(api('/retailers/ret-1/users'), () => HttpResponse.json({ items: list() })),
  ];
  const usersTable = () => screen.findByRole('table', { name: 'Portal users' });
  const rowOf = async (name: string) =>
    (await within(await usersTable()).findByText(name)).closest('tr') as HTMLElement;

  it('lists portal users and invitations with their status', async () => {
    signInWith(READ);
    server.use(...handlers(() => USERS));
    await renderRoute('/master/retailers/ret-1');

    const karim = await rowOf('Karim Rahman');
    expect(within(karim).getByText('Active')).toBeInTheDocument();
    expect(within(karim).getByText('+8801711000001')).toBeInTheDocument();
    expect(within(karim).getByText('Never')).toBeInTheDocument();
    expect(within(await rowOf('Salma Begum')).getByText('Locked')).toBeInTheDocument();
    expect(within(await rowOf('Joy Das')).getByText('Invited')).toBeInTheDocument();
    expect(within(await rowOf('Old Hand')).getByText('Deactivated')).toBeInTheDocument();
  });

  it('is read-only without retailers.manage', async () => {
    signInWith(READ);
    server.use(...handlers(() => USERS));
    await renderRoute('/master/retailers/ret-1');

    await rowOf('Karim Rahman');
    expect(screen.queryByRole('button', { name: 'Invite portal user' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Actions for/ })).not.toBeInTheDocument();
  });

  it('shows an empty state and an error with retry', async () => {
    signInWith(READ);
    let fail = true;
    server.use(
      ...lookups(),
      http.get(api('/retailers/ret-1'), () => HttpResponse.json(retailer())),
      http.get(api('/retailers/ret-1/users'), () =>
        fail ? problem(500, 'INTERNAL_ERROR') : HttpResponse.json({ items: [] }),
      ),
    );
    await renderRoute('/master/retailers/ret-1');

    await screen.findByText('Something went wrong on our side. Please try again.');
    fail = false;
    const retry = await screen.findAllByRole('button', { name: 'Retry' });
    await userEvent.click(retry[0]!);
    expect(await screen.findByText('No portal users yet')).toBeInTheDocument();
  });

  it('invites by phone with an idempotency key and shows the new invitation', async () => {
    signInWith(MANAGE);
    let items = [portalUser()];
    const post = vi.fn<(call: { body: unknown; key: string | null }) => void>();
    server.use(
      ...handlers(() => items),
      http.post(api('/retailers/ret-1/users'), async ({ request }) => {
        const invited = portalUser({ id: 'inv-1', name: 'Nila Akter', status: 'INVITED' });
        post({ body: await request.json(), key: request.headers.get('Idempotency-Key') });
        items = [...items, invited];
        return HttpResponse.json(invited, { status: 201 });
      }),
    );
    await renderRoute('/master/retailers/ret-1');
    await rowOf('Karim Rahman');

    await userEvent.click(screen.getByRole('button', { name: 'Invite portal user' }));
    const dialog = await screen.findByRole('dialog', { name: 'Invite a portal user' });
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Nila Akter');
    await userEvent.type(within(dialog).getByLabelText('Phone'), '01711-000 002');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send invitation' }));

    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls[0]?.[0]).toMatchObject({
      body: { name: 'Nila Akter', phone: '01711000002' },
    });
    expect(post.mock.calls[0]?.[0]?.key).toEqual(expect.any(String));
    expect(await screen.findByText('Invitation sent to Nila Akter.')).toBeInTheDocument();
    expect(within(await rowOf('Nila Akter')).getByText('Invited')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('checks the form before calling the API', async () => {
    signInWith(MANAGE);
    const post = vi.fn();
    server.use(...handlers(() => []), http.post(api('/retailers/ret-1/users'), post));
    await renderRoute('/master/retailers/ret-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Invite portal user' }));
    const dialog = await screen.findByRole('dialog', { name: 'Invite a portal user' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send invitation' }));
    expect(await within(dialog).findAllByText('This field is required.')).toHaveLength(2);

    await userEvent.type(within(dialog).getByLabelText('Name'), 'Nila');
    await userEvent.type(within(dialog).getByLabelText('Phone'), 'abc');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send invitation' }));
    expect(
      await within(dialog).findByText('Enter a phone number, e.g. 01711000000 or +8801711000000.'),
    ).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('shows the server field error on the phone and keeps the dialog open', async () => {
    signInWith(MANAGE);
    server.use(
      ...handlers(() => []),
      http.post(api('/retailers/ret-1/users'), () =>
        problem(400, 'VALIDATION_FAILED', {
          errors: [{ pointer: '/phone', code: 'PHONE_INVALID' }],
        }),
      ),
    );
    await renderRoute('/master/retailers/ret-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Invite portal user' }));
    const dialog = await screen.findByRole('dialog', { name: 'Invite a portal user' });
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Nila Akter');
    await userEvent.type(within(dialog).getByLabelText('Phone'), '123456');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send invitation' }));

    expect(await within(dialog).findByText('Enter a valid phone number.')).toBeInTheDocument();
    expect(dialog).toBeInTheDocument();
  });

  it('deactivates a user after confirmation, but offers nothing for an invitation', async () => {
    signInWith(MANAGE);
    let items = USERS;
    const post = vi.fn();
    server.use(
      ...handlers(() => items),
      http.post(api('/retailers/ret-1/users/pu-2/deactivate'), () => {
        post();
        const done = portalUser({ id: 'pu-2', name: 'Salma Begum', status: 'DISABLED' });
        items = items.map((u) => (u.id === 'pu-2' ? done : u));
        return HttpResponse.json(done);
      }),
    );
    await renderRoute('/master/retailers/ret-1');
    await rowOf('Karim Rahman');

    // Invited (invitation id) and already deactivated rows have no actions.
    expect(screen.queryByRole('button', { name: 'Actions for Joy Das' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Actions for Old Hand' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Actions for Salma Begum' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Deactivate' }));
    const dialog = await screen.findByRole('dialog', { name: 'Deactivate Salma Begum?' });
    expect(post).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }));

    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Portal user deactivated.')).toBeInTheDocument();
    await waitFor(async () =>
      expect(within(await rowOf('Salma Begum')).getByText('Deactivated')).toBeInTheDocument(),
    );
  });

  it('tells the user when deactivating fails', async () => {
    signInWith(MANAGE);
    server.use(
      ...handlers(() => USERS),
      http.post(api('/retailers/ret-1/users/pu-1/deactivate'), () => problem(404, 'NOT_FOUND')),
    );
    await renderRoute('/master/retailers/ret-1');
    await rowOf('Karim Rahman');

    await userEvent.click(screen.getByRole('button', { name: 'Actions for Karim Rahman' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Deactivate' }));
    const dialog = await screen.findByRole('dialog', { name: 'Deactivate Karim Rahman?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }));

    expect(
      await screen.findByText("We couldn't find this record. It may have been removed."),
    ).toBeInTheDocument();
    expect(within(await rowOf('Karim Rahman')).getByText('Active')).toBeInTheDocument();
  });
});
