import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { importJob, page, signInWith } from '../../../test/fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';
import { pollDelay } from './import-types';

const PERMISSIONS = ['imports.catalogue'];
const REPORT =
  'row,column,code,message\n3,sku,DUPLICATE_SKU,"SKU ""COLA-250"" appears twice"\n7,price,INVALID_NUMBER,Not a number\n';

describe('pollDelay', () => {
  it('waits 1 s, 2 s, 5 s and then 5 s again', () => {
    expect([1, 2, 3, 4, 5, 20].map(pollDelay)).toEqual([1000, 2000, 5000, 5000, 5000, 5000]);
    expect(pollDelay(0)).toBe(1000);
  });
});

describe('Import hub and upload (FE-2.04)', () => {
  beforeEach(() => {
    authSession.reset();
    // jsdom's FormData is not understood by Node's fetch; use Node's own (the browser has one).
    return new Response(new URLSearchParams('a=b'))
      .formData()
      .then((data) => vi.stubGlobal('FormData', data.constructor));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('says imports are all-or-nothing and lists the history', async () => {
    signInWith(PERMISSIONS);
    server.use(
      http.get(api('/imports'), () =>
        HttpResponse.json(
          page([
            importJob({
              id: 'imp-1',
              status: 'COMPLETED',
              fileName: 'january.csv',
              completedAt: '2026-12-10T09:05:00Z',
            }),
            importJob({ id: 'imp-2', status: 'FAILED', fileName: 'broken.csv', rowsFailed: 4 }),
          ]),
        ),
      ),
    );
    await renderRoute('/master/imports');

    expect(await screen.findByText('All or nothing')).toBeInTheDocument();
    expect(screen.getByText(/nothing is imported/)).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Import history' });
    expect(await within(table).findByRole('link', { name: 'january.csv' })).toBeInTheDocument();
    expect(within(table).getByText('120 rows, 4 with errors')).toBeInTheDocument();
    expect(within(table).getByText('Completed')).toBeInTheDocument();
    expect(within(table).getByText('Failed')).toBeInTheDocument();
  });

  it('uploads with a fresh Idempotency-Key for every attempt and opens the job', async () => {
    signInWith(PERMISSIONS);
    const keys: (string | null)[] = [];
    const types: string[] = [];
    server.use(
      http.get(api('/imports'), () => HttpResponse.json(page([]))),
      http.get(api('/imports/imp-9'), () => HttpResponse.json(importJob({ id: 'imp-9' }))),
      http.post(api('/imports/:type'), async ({ request, params }) => {
        keys.push(request.headers.get('Idempotency-Key'));
        types.push(String(params.type));
        // The CSV travels as the multipart field `file` (jsdom cannot send the file bytes).
        expect((await request.formData()).has('file')).toBe(true);
        return keys.length === 1
          ? problem(422, 'IMPORT_VALIDATION_FAILED')
          : HttpResponse.json(importJob({ id: 'imp-9' }), { status: 202 });
      }),
    );
    const { router } = await renderRoute('/master/imports');

    await userEvent.selectOptions(await screen.findByLabelText('What to import'), 'Price lists');
    const file = new File(['sku,price\nA,1\n'], 'prices.csv', { type: 'text/csv' });
    await userEvent.upload(screen.getByLabelText('CSV file'), file);
    await userEvent.click(screen.getByRole('button', { name: 'Upload and check' }));
    await waitFor(() => expect(keys).toHaveLength(1));
    await userEvent.click(await screen.findByRole('button', { name: 'Upload and check' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/master/imports/imp-9'));
    expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(keys[1]).toMatch(/^[0-9a-f-]{36}$/);
    expect(keys[0]).not.toBe(keys[1]);
    expect(types).toEqual(['price-lists', 'price-lists']);
  });

  it('downloads the template for the chosen type', async () => {
    signInWith(PERMISSIONS);
    const template = vi.fn(
      () => new HttpResponse('sku,name\n', { headers: { 'Content-Type': 'text/csv' } }),
    );
    server.use(
      http.get(api('/imports'), () => HttpResponse.json(page([]))),
      http.get(api('/imports/templates/:type'), ({ params }) => {
        expect(params.type).toBe('retailers');
        return template();
      }),
    );
    const createUrl = vi.fn(() => 'blob:test');
    URL.createObjectURL = createUrl;
    URL.revokeObjectURL = vi.fn();
    // jsdom cannot navigate to a blob link.
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    await renderRoute('/master/imports');

    await userEvent.selectOptions(await screen.findByLabelText('What to import'), 'Retailers');
    await userEvent.click(screen.getByRole('button', { name: 'Download template' }));

    await waitFor(() => expect(template).toHaveBeenCalled());
    await waitFor(() => expect(createUrl).toHaveBeenCalled());
  });

  it('needs imports.catalogue', async () => {
    signInWith(['catalogue.read']);
    await renderRoute('/master/imports');
    expect(await screen.findByText("You don't have access to this page")).toBeInTheDocument();
  });
});

describe('Import job polling (FE-2.04)', () => {
  beforeEach(() => {
    authSession.reset();
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => vi.useRealTimers());

  const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  it('polls after 1 s, 2 s, 5 s, 5 s and stops at COMPLETED', async () => {
    signInWith(PERMISSIONS);
    const script = [
      importJob({ status: 'QUEUED' }),
      importJob({ status: 'QUEUED' }),
      importJob({ status: 'VALIDATING', rowsProcessed: 60 }),
      importJob({ status: 'VALIDATING', rowsProcessed: 90 }),
      importJob({ status: 'COMPLETED', rowsProcessed: 120, completedAt: '2026-12-10T09:05:00Z' }),
    ];
    const times: number[] = [];
    server.use(
      http.get(api('/imports/imp-1'), () => {
        times.push(Date.now());
        return HttpResponse.json(script[Math.min(times.length - 1, script.length - 1)]);
      }),
    );
    await renderRoute('/master/imports/imp-1');

    expect(await screen.findByText('Waiting to start…')).toBeInTheDocument();
    const untilCall = async (n: number) => {
      for (let step = 0; step < 100 && times.length < n; step += 1) await advance(100);
      await waitFor(() => expect(times.length).toBeGreaterThanOrEqual(n));
    };
    await untilCall(3);
    expect(await screen.findByText('Checking your file…')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Import progress' })).toHaveAttribute(
      'aria-valuenow',
      '50',
    );
    expect(screen.getByText('60 of 120 rows checked')).toBeInTheDocument();
    await untilCall(5);
    expect(await screen.findByText('The import is complete.')).toBeInTheDocument();
    expect(screen.getByText('120 rows were imported.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel import' })).not.toBeInTheDocument();

    const gaps = times.slice(1).map((time, index) => time - (times[index] ?? 0));
    [1000, 2000, 5000, 5000].forEach((expected, index) => {
      expect(gaps[index]).toBeGreaterThanOrEqual(expected);
      expect(gaps[index]).toBeLessThan(expected + 400);
    });
    await advance(30_000);
    expect(times).toHaveLength(5);
  });

  it('shows the error report for FAILED: the first rows in a table and a download', async () => {
    signInWith(PERMISSIONS);
    server.use(
      http.get(api('/imports/imp-1'), () =>
        HttpResponse.json(
          importJob({ status: 'FAILED', rowsProcessed: 120, rowsFailed: 2, errorReportUrl: '/x' }),
        ),
      ),
      http.get(
        api('/imports/imp-1/error-report'),
        () => new HttpResponse(REPORT, { headers: { 'Content-Type': 'text/csv' } }),
      ),
    );
    const createUrl = vi.fn(() => 'blob:report');
    URL.createObjectURL = createUrl;
    URL.revokeObjectURL = vi.fn();
    // jsdom cannot navigate to a blob link.
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    await renderRoute('/master/imports/imp-1');

    expect(
      await screen.findByText('Nothing was imported', { selector: 'h5, div, p, h4, h3' }),
    ).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Error report' });
    expect(within(table).getByText('DUPLICATE_SKU')).toBeInTheDocument();
    expect(within(table).getByText('SKU "COLA-250" appears twice')).toBeInTheDocument();
    expect(within(table).getByText('INVALID_NUMBER')).toBeInTheDocument();
    expect(screen.getByText('Showing all 2 errors.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Download error report' }));
    await waitFor(() => expect(createUrl).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Cancel import' })).not.toBeInTheDocument();
  });

  it('cancels while QUEUED after confirming, then shows CANCELLED', async () => {
    signInWith(PERMISSIONS);
    let cancelled = false;
    const cancel = vi.fn(() => {
      cancelled = true;
      return HttpResponse.json(importJob({ status: 'CANCELLED' }));
    });
    server.use(
      http.get(api('/imports/imp-1'), () =>
        HttpResponse.json(
          importJob({
            status: cancelled ? 'CANCELLED' : 'QUEUED',
            ...(cancelled ? { completedAt: '2026-12-10T09:01:00Z' } : {}),
          }),
        ),
      ),
      http.post(api('/imports/imp-1/cancel'), cancel),
    );
    await renderRoute('/master/imports/imp-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Cancel import' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Cancel this import?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel import' }));

    await waitFor(() => expect(cancel).toHaveBeenCalledTimes(1));
    await advance(1100);
    expect(await screen.findByText(/You cancelled this import/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel import' })).not.toBeInTheDocument();
  });

  it('offers cancel while VALIDATING and explains a refused cancel', async () => {
    signInWith(PERMISSIONS);
    server.use(
      http.get(api('/imports/imp-1'), () =>
        HttpResponse.json(importJob({ status: 'VALIDATING', rowsProcessed: 10 })),
      ),
      http.post(api('/imports/imp-1/cancel'), () => problem(409, 'IMPORT_NOT_CANCELLABLE')),
    );
    await renderRoute('/master/imports/imp-1');

    await userEvent.click(await screen.findByRole('button', { name: 'Cancel import' }));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel import' }));

    expect(await screen.findByText('This import has already finished.')).toBeInTheDocument();
  });

  it('stops polling and shows an error when the job cannot be loaded', async () => {
    signInWith(PERMISSIONS);
    let calls = 0;
    server.use(
      http.get(api('/imports/imp-404'), () => {
        calls += 1;
        return problem(404, 'NOT_FOUND');
      }),
    );
    await renderRoute('/master/imports/imp-404');

    await screen.findByRole('link', { name: /Back to imports/ });
    await advance(20_000);
    expect(calls).toBe(1);
  });
});
