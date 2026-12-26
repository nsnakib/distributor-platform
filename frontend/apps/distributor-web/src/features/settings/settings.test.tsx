import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lookups, page, signInWith, taxRate, tenantSettings } from '../../../test/fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';

describe('Tenant settings (FE-2.03)', () => {
  beforeEach(() => authSession.reset());

  it('shows the workspace identity read-only and the editable numbering', async () => {
    signInWith(['settings.read', 'settings.manage', 'pricing.read']);
    server.use(
      ...lookups(),
      http.get(api('/tenant-settings'), () => HttpResponse.json(tenantSettings())),
    );
    await renderRoute('/settings/general');

    expect(await screen.findByRole('heading', { name: 'General settings' })).toBeInTheDocument();
    expect(await screen.findByText('Business name')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Business name' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Order number prefix')).toHaveValue('ORD');
  });

  it('saves a JSON merge patch with the version and exact basis points', async () => {
    signInWith(['settings.read', 'settings.manage']);
    const patch = vi.fn();
    server.use(
      http.get(api('/tenant-settings'), () => HttpResponse.json(tenantSettings())),
      http.patch(api('/tenant-settings'), async ({ request }) => {
        patch({ body: await request.json(), ifMatch: request.headers.get('If-Match') });
        return HttpResponse.json(tenantSettings({ manualDiscountCapBps: 1275, version: 5 }));
      }),
    );
    await renderRoute('/settings/ordering');

    const cap = await screen.findByLabelText('Manual discount cap');
    expect(cap).toHaveValue('5.00');
    await userEvent.clear(cap);
    await userEvent.type(cap, '12.75');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(patch).toHaveBeenCalled());
    expect(patch).toHaveBeenCalledWith({ body: { manualDiscountCapBps: 1275 }, ifMatch: '"4"' });
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
  });

  it('rejects more than two decimals in the percentage', async () => {
    signInWith(['settings.read', 'settings.manage']);
    const patch = vi.fn();
    server.use(
      http.get(api('/tenant-settings'), () => HttpResponse.json(tenantSettings())),
      http.patch(api('/tenant-settings'), patch),
    );
    await renderRoute('/settings/ordering');

    const cap = await screen.findByLabelText('Manual discount cap');
    await userEvent.clear(cap);
    await userEvent.type(cap, '12.755');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(
      await screen.findByText('Enter a percentage between 0 and 100 with up to 2 decimals.'),
    ).toBeInTheDocument();
    expect(patch).not.toHaveBeenCalled();
  });

  it('handles a save conflict: shows both values, then saves on top of the latest version', async () => {
    signInWith(['settings.read', 'settings.manage']);
    const patches: { body: unknown; ifMatch: string | null }[] = [];
    let current = tenantSettings();
    server.use(
      http.get(api('/tenant-settings'), () => HttpResponse.json(current)),
      http.patch(api('/tenant-settings'), async ({ request }) => {
        const ifMatch = request.headers.get('If-Match');
        patches.push({ body: await request.json(), ifMatch });
        if (ifMatch === '"4"') {
          // Someone else saved a different cap first.
          current = tenantSettings({ manualDiscountCapBps: 300, version: 5 });
          return problem(412, 'VERSION_CONFLICT');
        }
        return HttpResponse.json(tenantSettings({ manualDiscountCapBps: 900, version: 6 }));
      }),
    );
    await renderRoute('/settings/ordering');

    const cap = await screen.findByLabelText('Manual discount cap');
    await userEvent.clear(cap);
    await userEvent.type(cap, '9');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    const dialog = await screen.findByRole('alertdialog', { name: 'Someone else changed this' });
    const table = within(dialog).getByRole('table');
    expect(within(table).getByText('Manual discount cap')).toBeInTheDocument();
    expect(within(table).getByText('9%')).toBeInTheDocument();
    expect(within(table).getByText('3.00%')).toBeInTheDocument();
    expect(within(table).getByText('Changed by someone else too')).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep my edits' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(patches).toHaveLength(2));
    expect(patches[1]).toEqual({ body: { manualDiscountCapBps: 900 }, ifMatch: '"5"' });
  });

  it('is read-only with settings.read only', async () => {
    signInWith(['settings.read']);
    server.use(http.get(api('/tenant-settings'), () => HttpResponse.json(tenantSettings())));
    await renderRoute('/settings/ordering');

    expect(await screen.findByLabelText('Manual discount cap')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(screen.getByText(/do not have permission to change/)).toBeInTheDocument();
  });

  it('needs settings.read', async () => {
    signInWith(['catalogue.read']);
    await renderRoute('/settings/portal');
    expect(await screen.findByText("You don't have access to this page")).toBeInTheDocument();
  });
});

describe('Tax rates (FE-2.03)', () => {
  beforeEach(() => authSession.reset());

  it('lists rates as percentages and creates one with exact basis points', async () => {
    signInWith(['settings.read', 'settings.manage']);
    const created = vi.fn();
    server.use(
      http.get(api('/tenant-settings'), () => HttpResponse.json(tenantSettings())),
      http.get(api('/tax-rates'), () => HttpResponse.json(page([taxRate()]))),
      http.post(api('/tax-rates'), async ({ request }) => {
        created(await request.json());
        return HttpResponse.json(
          taxRate({ id: 'tax-2', categoryCode: 'REDUCED', name: 'Reduced', rateBps: 525 }),
          {
            status: 201,
          },
        );
      }),
    );
    await renderRoute('/settings/tax');

    const table = await screen.findByRole('table', { name: 'Tax rates' });
    expect(await within(table).findByText('15%')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'New tax rate' }));
    const sheet = await screen.findByRole('dialog', { name: 'New tax rate' });
    await userEvent.type(within(sheet).getByLabelText('Name'), 'Reduced');
    await userEvent.type(within(sheet).getByLabelText('Tax category code'), 'REDUCED');
    await userEvent.type(within(sheet).getByLabelText('Rate'), '5.25');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(created).toHaveBeenCalled());
    expect(created.mock.calls[0]?.[0]).toMatchObject({
      name: 'Reduced',
      categoryCode: 'REDUCED',
      rateBps: 525,
    });
  });
});
