import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lookups, product, signInWith } from '../../test/fixtures';
import { renderRoute } from '../../test/render';
import { server } from '../../test/setup';

/**
 * FE-2.04: the 412 conflict prompt used by every edit form, exercised through the product form
 * (the same hook backs categories, warehouses, routes, retailers, price lists, tax and settings).
 */
describe('Edit conflict prompt (412 VERSION_CONFLICT)', () => {
  beforeEach(() => authSession.reset());

  const setup = () => {
    signInWith(['catalogue.read', 'catalogue.manage', 'settings.read']);
    // Version 3 is what the form was loaded with; someone else saved version 4 (name and SKU).
    let current = product();
    const patches: { body: unknown; ifMatch: string | null }[] = [];
    server.use(
      ...lookups(),
      http.get(api('/products/prod-1'), () => HttpResponse.json(current)),
      http.patch(api('/products/prod-1'), async ({ request }) => {
        const ifMatch = request.headers.get('If-Match');
        patches.push({ body: await request.json(), ifMatch });
        if (ifMatch !== '"4"') {
          current = product({ name: 'Cola Classic 250 ml', sku: 'COLA-251', version: 4 });
          return problem(412, 'VERSION_CONFLICT');
        }
        return HttpResponse.json(
          product({ name: 'Cola Zero 250 ml', sku: 'COLA-251', version: 5 }),
        );
      }),
    );
    return { patches };
  };

  it('lists the changed fields, and "Keep my edits" saves on top of the latest version', async () => {
    const { patches } = setup();
    await renderRoute('/master/products/prod-1');
    const name = await screen.findByLabelText('Name');
    await userEvent.clear(name);
    await userEvent.type(name, 'Cola Zero 250 ml');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    const dialog = await screen.findByRole('alertdialog', { name: 'Someone else changed this' });
    const table = within(dialog).getByRole('table', { name: 'Fields you changed' });
    expect(within(table).getByText('Name')).toBeInTheDocument();
    expect(within(table).getByText('Cola Zero 250 ml')).toBeInTheDocument();
    expect(within(table).getByText('Cola Classic 250 ml')).toBeInTheDocument();
    // Only the field the user changed is listed, not the one the other person changed.
    expect(within(table).queryByText('SKU')).not.toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep my edits' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Name')).toHaveValue('Cola Zero 250 ml');
    // Fields the user did not touch follow the latest saved version.
    expect(screen.getByLabelText('SKU')).toHaveValue('COLA-251');

    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(patches).toHaveLength(2));
    expect(patches[0]).toEqual({ body: { name: 'Cola Zero 250 ml' }, ifMatch: '"3"' });
    expect(patches[1]).toEqual({ body: { name: 'Cola Zero 250 ml' }, ifMatch: '"4"' });
  });

  it('"Reload latest" discards the edits and shows the saved values', async () => {
    const { patches } = setup();
    await renderRoute('/master/products/prod-1');
    const name = await screen.findByLabelText('Name');
    await userEvent.clear(name);
    await userEvent.type(name, 'My own name');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    const dialog = await screen.findByRole('alertdialog', { name: 'Someone else changed this' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reload latest' }));

    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('Cola Classic 250 ml'));
    expect(screen.getByLabelText('SKU')).toHaveValue('COLA-251');
    expect(patches).toHaveLength(1);
  });

  it('cannot be dismissed without choosing', async () => {
    setup();
    await renderRoute('/master/products/prod-1');
    const name = await screen.findByLabelText('Name');
    await userEvent.type(name, ' X');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    const dialog = await screen.findByRole('alertdialog');

    await userEvent.keyboard('{Escape}');
    expect(dialog).toBeInTheDocument();
  });

  it('does not call the API when nothing changed', async () => {
    signInWith(['catalogue.read', 'catalogue.manage', 'settings.read']);
    const patch = vi.fn();
    server.use(
      ...lookups(),
      http.get(api('/products/prod-1'), () => HttpResponse.json(product())),
      http.patch(api('/products/prod-1'), () => {
        patch();
        return HttpResponse.json(product());
      }),
    );
    await renderRoute('/master/products/prod-1');
    await screen.findByLabelText('Name');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('No changes to save.')).toBeInTheDocument();
    expect(patch).not.toHaveBeenCalled();
  });
});
