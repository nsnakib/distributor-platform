import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { importJob, lookups, signInWith, tenantSettings, warehouse } from '../../../test/fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';
import { OPENING_STOCK_TEMPLATE } from './opening-stock-page';

const PERMISSIONS = ['imports.opening-stock', 'warehouses.read'];
const TWO_WAREHOUSES = lookups({
  warehouses: [warehouse(), warehouse({ id: 'wh-2', code: 'CTG', name: 'Chittagong' })],
});

const chooseFile = async () =>
  userEvent.upload(
    await screen.findByLabelText('CSV file'),
    new File(['sku,unit_name,quantity\nCOLA-250,CASE,10\n'], 'opening.csv', { type: 'text/csv' }),
  );

describe('Opening stock import (FE-4.03)', () => {
  beforeEach(() => {
    authSession.reset();
    // jsdom's FormData is not understood by Node's fetch; use Node's own (the browser has one).
    return new Response(new URLSearchParams('a=b'))
      .formData()
      .then((data) => vi.stubGlobal('FormData', data.constructor));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('asks for the warehouse before it uploads anything', async () => {
    signInWith(PERMISSIONS);
    const post = vi.fn(() => HttpResponse.json(importJob(), { status: 202 }));
    server.use(...TWO_WAREHOUSES, http.post(api('/imports/:type'), post));
    await renderRoute('/stock/opening-import');

    await chooseFile();
    await userEvent.click(screen.getByRole('button', { name: 'Upload and check' }));

    expect(await screen.findByText('This field is required.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  it('uploads the file with its warehouse as opening-stock and opens the job', async () => {
    signInWith([...PERMISSIONS, 'imports.catalogue']);
    const calls: { type: string; key: string | null; warehouseId: unknown; file: boolean }[] = [];
    server.use(
      ...TWO_WAREHOUSES,
      http.get(api('/imports/imp-9'), () =>
        HttpResponse.json(importJob({ id: 'imp-9', type: 'OPENING_STOCK' })),
      ),
      http.post(api('/imports/:type'), async ({ request, params }) => {
        const form = await request.formData();
        calls.push({
          type: String(params.type),
          key: request.headers.get('Idempotency-Key'),
          warehouseId: form.get('warehouseId'),
          file: form.has('file'),
        });
        return HttpResponse.json(importJob({ id: 'imp-9', type: 'OPENING_STOCK' }), {
          status: 202,
        });
      }),
    );
    const { router } = await renderRoute('/stock/opening-import');

    await screen.findByRole('option', { name: 'Chittagong' });
    await userEvent.selectOptions(screen.getByLabelText('Warehouse'), 'Chittagong');
    await chooseFile();
    await userEvent.click(screen.getByRole('button', { name: 'Upload and check' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/master/imports/imp-9'));
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ type: 'opening-stock', warehouseId: 'wh-2', file: true });
    expect(calls[0]?.key).toMatch(/^[0-9a-f-]{36}$/);
    // The shared job screen knows the new type.
    expect(await screen.findByText('Opening stock')).toBeInTheDocument();
  });

  it('preselects the only warehouse and, without job access, confirms the upload here', async () => {
    signInWith(PERMISSIONS);
    server.use(
      ...lookups(),
      http.post(api('/imports/:type'), () =>
        HttpResponse.json(importJob({ id: 'imp-3', fileName: 'opening.csv' }), { status: 202 }),
      ),
    );
    const { router } = await renderRoute('/stock/opening-import');

    await waitFor(() => expect(screen.getByLabelText('Warehouse')).toHaveValue('wh-1'));
    await chooseFile();
    await userEvent.click(screen.getByRole('button', { name: 'Upload and check' }));

    expect(await screen.findByText('File accepted')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/stock/opening-import');
  });

  it('says why opening stock is refused after go-live and when it was loaded already', async () => {
    signInWith(PERMISSIONS);
    const answers = [
      () => problem(422, 'OPENING_IMPORT_AFTER_GO_LIVE'),
      () => problem(422, 'OPENING_IMPORT_ALREADY_APPLIED'),
    ];
    let calls = 0;
    server.use(
      ...lookups(),
      http.post(
        api('/imports/:type'),
        () => answers[calls++]?.() ?? problem(500, 'INTERNAL_ERROR'),
      ),
    );
    await renderRoute('/stock/opening-import');

    await chooseFile();
    await userEvent.click(screen.getByRole('button', { name: 'Upload and check' }));
    expect(
      await screen.findByText(/only be loaded before the go-live date\. Use a stock adjustment/),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Upload and check' }));
    expect(
      await screen.findByText(/already loaded for a product in this warehouse/),
    ).toBeInTheDocument();
  });

  it('warns up front when the go-live date has passed', async () => {
    signInWith([...PERMISSIONS, 'settings.read']);
    server.use(
      ...lookups(),
      http.get(api('/tenant-settings'), () =>
        HttpResponse.json(tenantSettings({ goLiveDate: '2026-01-01' })),
      ),
    );
    await renderRoute('/stock/opening-import');
    expect(await screen.findByText('The go-live date has passed')).toBeInTheDocument();
  });

  it('downloads a template with the three columns', async () => {
    signInWith(PERMISSIONS);
    server.use(...lookups());
    let saved: Blob | undefined;
    URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
      saved = blob as Blob;
      return 'blob:test';
    });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    await renderRoute('/stock/opening-import');

    await userEvent.click(await screen.findByRole('button', { name: 'Download template' }));

    await waitFor(() => expect(saved).toBeDefined());
    expect(await saved?.text()).toBe(OPENING_STOCK_TEMPLATE);
    expect(OPENING_STOCK_TEMPLATE.split('\n')[0]).toBe('sku,unit_name,quantity');
  });

  it('needs imports.opening-stock', async () => {
    signInWith(['imports.catalogue']);
    await renderRoute('/stock/opening-import');
    expect(await screen.findByText(/permission/i)).toBeInTheDocument();
  });
});
