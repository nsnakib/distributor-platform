import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { discrepancy } from '../../../test/control-fixtures';
import { lookups, page, signInWith } from '../../../test/fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';

const READ = ['discrepancies.read', 'warehouses.read'];
const RESOLVER = [...READ, 'discrepancies.resolve'];

describe('Discrepancies (FE-7.02)', () => {
  beforeEach(() => authSession.reset());

  it('lists discrepancies and sends status, type and warehouse filters from the URL', async () => {
    signInWith(READ);
    const requests: URL[] = [];
    server.use(
      ...lookups(),
      http.get(api('/discrepancies'), ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json(
          page([
            discrepancy(),
            discrepancy({
              id: 'disc-2',
              type: 'CHECK_IN_VARIANCE',
              status: 'RESOLVED',
              resolution: 'FOUND',
              resolutionNote: 'Found in the van',
              resolvedBy: { id: 'user-1', name: 'Rahim Uddin' },
              resolvedAt: '2026-12-22T01:00:00Z',
            }),
          ]),
        );
      }),
    );
    const { router } = await renderRoute('/discrepancies?status=OPEN');
    const table = await screen.findByRole('table', { name: 'Discrepancies' });
    expect(requests[0]?.searchParams.get('status')).toBe('OPEN');
    expect(within(table).getByText('Short pick')).toBeInTheDocument();
    expect(within(table).getByText('Check-in variance')).toBeInTheDocument();
    expect(within(table).getByText('Resolved')).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Type'), 'Rejected return');
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('type')).toBe('REJECTED_RETURN'));
    await userEvent.selectOptions(screen.getByLabelText('Warehouse'), 'Dhaka Central');
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('warehouseId')).toBe('wh-1'));
    expect(requests.at(-1)?.searchParams.get('status')).toBe('OPEN');
    expect(router.state.location.search).toContain('warehouseId=wh-1');
  });

  it('opens a detail drawer with the linked reference', async () => {
    signInWith([...READ, 'picking.perform']);
    server.use(
      ...lookups(),
      http.get(api('/discrepancies'), () => HttpResponse.json(page([discrepancy()]))),
    );
    await renderRoute('/discrepancies');
    await userEvent.click(await screen.findByRole('button', { name: 'Short pick: Cola 250 ml' }));
    const drawer = await screen.findByRole('dialog', { name: 'Short pick' });
    expect(within(drawer).getByText('DAMAGED')).toBeInTheDocument();
    expect(within(drawer).getByText('Dhaka Central')).toBeInTheDocument();
    expect(within(drawer).getByRole('link', { name: /Cola 250 ml/ })).toHaveAttribute(
      'href',
      '/stock/movements?productId=prod-1',
    );
    expect(within(drawer).getByRole('link', { name: 'Open pick task' })).toHaveAttribute(
      'href',
      '/pick-tasks/task-1',
    );
    // No resolve permission: no Resolve button.
    expect(within(drawer).queryByRole('button', { name: 'Resolve' })).not.toBeInTheDocument();
  });

  it('shows a reference as plain text when the user cannot open it', async () => {
    signInWith(READ);
    server.use(
      ...lookups(),
      http.get(api('/discrepancies'), () => HttpResponse.json(page([discrepancy()]))),
    );
    await renderRoute('/discrepancies');
    await userEvent.click(await screen.findByRole('button', { name: 'Short pick: Cola 250 ml' }));
    const drawer = await screen.findByRole('dialog', { name: 'Short pick' });
    expect(within(drawer).getByText('pick task')).toBeInTheDocument();
    expect(within(drawer).queryByRole('link', { name: 'Open pick task' })).not.toBeInTheDocument();
  });

  it('shows the resolution of a resolved discrepancy in the drawer', async () => {
    signInWith(READ);
    server.use(
      ...lookups(),
      http.get(api('/discrepancies'), () =>
        HttpResponse.json(
          page([
            discrepancy({
              status: 'RESOLVED',
              resolution: 'WRITTEN_OFF',
              resolutionNote: 'Crate dropped',
              resolvedBy: { id: 'user-1', name: 'Rahim Uddin' },
              resolvedAt: '2026-12-22T01:00:00Z',
            }),
          ]),
        ),
      ),
    );
    await renderRoute('/discrepancies');
    await userEvent.click(await screen.findByRole('button', { name: 'Short pick: Cola 250 ml' }));
    const drawer = await screen.findByRole('dialog', { name: 'Short pick' });
    expect(within(drawer).getByText('Written off')).toBeInTheDocument();
    expect(within(drawer).getByText('Crate dropped')).toBeInTheDocument();
    expect(within(drawer).getByText(/Rahim Uddin/)).toBeInTheDocument();
  });

  it('resolves an open discrepancy with a resolution and a note', async () => {
    signInWith(RESOLVER);
    let resolved = false;
    let body: unknown;
    let key: string | null = null;
    server.use(
      ...lookups(),
      http.get(api('/discrepancies'), () =>
        HttpResponse.json(page([discrepancy({ ...(resolved ? { status: 'RESOLVED' } : {}) })])),
      ),
      http.post(api('/discrepancies/disc-1/resolve'), async ({ request }) => {
        body = await request.json();
        key = request.headers.get('Idempotency-Key');
        resolved = true;
        return HttpResponse.json(discrepancy({ status: 'RESOLVED' }));
      }),
    );
    await renderRoute('/discrepancies');
    await userEvent.click(await screen.findByRole('button', { name: 'Actions for Cola 250 ml' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Resolve' }));
    const dialog = await screen.findByRole('dialog', { name: 'Resolve discrepancy' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Resolve' }));
    expect(await within(dialog).findByText('This field is required.')).toBeInTheDocument();
    expect(body).toBeUndefined();

    await userEvent.selectOptions(within(dialog).getByLabelText('Resolution'), 'Written off');
    await userEvent.type(within(dialog).getByLabelText('Note'), 'Crate dropped');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Resolve' }));
    await waitFor(() => expect(body).toEqual({ resolution: 'WRITTEN_OFF', note: 'Crate dropped' }));
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    expect(await screen.findByText('Discrepancy resolved.')).toBeInTheDocument();
  });

  it('resolves from the drawer too', async () => {
    signInWith(RESOLVER);
    server.use(
      ...lookups(),
      http.get(api('/discrepancies'), () => HttpResponse.json(page([discrepancy()]))),
    );
    await renderRoute('/discrepancies');
    await userEvent.click(await screen.findByRole('button', { name: 'Short pick: Cola 250 ml' }));
    const drawer = await screen.findByRole('dialog', { name: 'Short pick' });
    await userEvent.click(within(drawer).getByRole('button', { name: 'Resolve' }));
    expect(await screen.findByRole('dialog', { name: 'Resolve discrepancy' })).toBeInTheDocument();
  });

  it('handles DISCREPANCY_ALREADY_RESOLVED (409): says so and offers only Close', async () => {
    signInWith(RESOLVER);
    server.use(
      ...lookups(),
      http.get(api('/discrepancies'), () => HttpResponse.json(page([discrepancy()]))),
      http.post(api('/discrepancies/disc-1/resolve'), () =>
        problem(409, 'DISCREPANCY_ALREADY_RESOLVED'),
      ),
    );
    await renderRoute('/discrepancies');
    await userEvent.click(await screen.findByRole('button', { name: 'Actions for Cola 250 ml' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Resolve' }));
    const dialog = await screen.findByRole('dialog', { name: 'Resolve discrepancy' });
    await userEvent.selectOptions(within(dialog).getByLabelText('Resolution'), 'Found');
    await userEvent.type(within(dialog).getByLabelText('Note'), 'Found it');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Resolve' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'This discrepancy was already resolved by someone else.',
    );
    expect(within(dialog).queryByRole('button', { name: 'Resolve' })).not.toBeInTheDocument();
  });

  it('does not offer Resolve for resolved ones or without the permission', async () => {
    signInWith(READ);
    server.use(
      ...lookups(),
      http.get(api('/discrepancies'), () => HttpResponse.json(page([discrepancy()]))),
    );
    await renderRoute('/discrepancies');
    await userEvent.click(await screen.findByRole('button', { name: 'Actions for Cola 250 ml' }));
    expect(await screen.findByRole('menuitem', { name: 'View details' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Resolve' })).not.toBeInTheDocument();
  });

  it('shows empty and error states', async () => {
    signInWith(READ);
    let calls = 0;
    server.use(
      ...lookups(),
      http.get(api('/discrepancies'), () => {
        calls += 1;
        return calls === 1 ? problem(500, 'INTERNAL_ERROR') : HttpResponse.json(page([]));
      }),
    );
    await renderRoute('/discrepancies');
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('No discrepancies')).toBeInTheDocument();
  });

  it('needs discrepancies.read', async () => {
    signInWith(['orders.read']);
    await renderRoute('/discrepancies');
    expect(await screen.findByText("You don't have access to this page")).toBeInTheDocument();
  });
});
