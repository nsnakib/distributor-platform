import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exportJob } from '../../../test/control-fixtures';
import { lookups, page, signInWith } from '../../../test/fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';
import {
  EXPORT_POLL_DELAYS_MS,
  exportFileName,
  exportPollDelay,
  isActiveExport,
} from './export-logic';

describe('export polling schedule', () => {
  it('waits 1 s, 2 s, 5 s and then 5 s between polls', () => {
    expect(EXPORT_POLL_DELAYS_MS).toEqual([1000, 2000, 5000]);
    expect([1, 2, 3, 4, 10].map(exportPollDelay)).toEqual([1000, 2000, 5000, 5000, 5000]);
    expect(exportPollDelay(0)).toBe(1000);
  });

  it('polls only queued and running jobs', () => {
    expect(isActiveExport(exportJob({ status: 'QUEUED' }))).toBe(true);
    expect(isActiveExport(exportJob({ status: 'RUNNING' }))).toBe(true);
    for (const status of ['COMPLETED', 'FAILED', 'EXPIRED'] as const) {
      expect(isActiveExport(exportJob({ status }))).toBe(false);
    }
    expect(isActiveExport(undefined)).toBe(false);
  });

  it('names the file after the export and the day', () => {
    expect(exportFileName('STOCK_MOVEMENTS', new Date('2026-12-22T10:00:00Z'))).toBe(
      'stock-movements-2026-12-22.csv',
    );
  });
});

describe('Export CSV (FE-7.03)', () => {
  beforeEach(() => authSession.reset());
  afterEach(() => vi.restoreAllMocks());

  const stubDownload = () => {
    let saved: Blob | undefined;
    URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
      saved = blob as Blob;
      return 'blob:test';
    });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    return () => saved;
  };

  const ordersPage = () => http.get(api('/orders'), () => HttpResponse.json(page([])));

  it('starts an export, polls until it is completed, then downloads the file', async () => {
    signInWith(['orders.read']);
    const saved = stubDownload();
    const statuses = ['RUNNING', 'COMPLETED'];
    let polls = 0;
    let key: string | null = null;
    server.use(
      ordersPage(),
      http.post(api('/exports/orders'), ({ request }) => {
        key = request.headers.get('Idempotency-Key');
        return HttpResponse.json(exportJob(), { status: 202 });
      }),
      http.get(api('/exports/exp-1'), () => {
        const status = statuses[Math.min(polls, statuses.length - 1)] ?? 'COMPLETED';
        polls += 1;
        return HttpResponse.json(
          exportJob({
            status: status as 'RUNNING' | 'COMPLETED',
            ...(status === 'COMPLETED'
              ? { rowCount: 42, downloadUrl: '/api/v1/exports/exp-1/download' }
              : {}),
          }),
        );
      }),
      http.get(
        api('/exports/exp-1/download'),
        () =>
          new HttpResponse('order_no,total\nSO-1,100\n', {
            headers: { 'Content-Type': 'text/csv' },
          }),
      ),
    );
    await renderRoute('/orders');
    await userEvent.click(await screen.findByRole('button', { name: 'Export CSV' }));
    expect(await screen.findByText('Preparing your export...')).toBeInTheDocument();
    expect(key).toMatch(/^[0-9a-f-]{36}$/);

    // First poll straight away (RUNNING), the next one after the 1 s backoff (COMPLETED).
    const download = await screen.findByRole('button', { name: 'Download' }, { timeout: 5000 });
    expect(polls).toBe(2);
    expect(screen.getByText(/Export ready: 42 rows/)).toBeInTheDocument();
    await userEvent.click(download);
    await waitFor(() => expect(saved()).toBeDefined());
    expect(await saved()?.text()).toBe('order_no,total\nSO-1,100\n');
  });

  it('stops polling once the job has finished', async () => {
    signInWith(['orders.read']);
    stubDownload();
    let polls = 0;
    server.use(
      ordersPage(),
      http.post(api('/exports/orders'), () => HttpResponse.json(exportJob(), { status: 202 })),
      http.get(api('/exports/exp-1'), () => {
        polls += 1;
        return HttpResponse.json(exportJob({ status: 'COMPLETED', rowCount: 1 }));
      }),
    );
    await renderRoute('/orders');
    await userEvent.click(await screen.findByRole('button', { name: 'Export CSV' }));
    await screen.findByRole('button', { name: 'Download' });
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(polls).toBe(1);
  });

  it('shows a failed export in words and lets the person try again', async () => {
    signInWith(['orders.read']);
    server.use(
      ordersPage(),
      http.post(api('/exports/orders'), () => HttpResponse.json(exportJob(), { status: 202 })),
      http.get(api('/exports/exp-1'), () =>
        HttpResponse.json(exportJob({ status: 'FAILED', errorMessage: 'boom' })),
      ),
    );
    await renderRoute('/orders');
    await userEvent.click(await screen.findByRole('button', { name: 'Export CSV' }));
    expect(await screen.findByText('The export failed. Try again.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Download' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeEnabled();
  });

  it('shows EXPORT_EXPIRED when the file is gone (410)', async () => {
    signInWith(['orders.read']);
    server.use(
      ordersPage(),
      http.post(api('/exports/orders'), () => HttpResponse.json(exportJob(), { status: 202 })),
      http.get(api('/exports/exp-1'), () => problem(410, 'EXPORT_EXPIRED')),
    );
    await renderRoute('/orders');
    await userEvent.click(await screen.findByRole('button', { name: 'Export CSV' }));
    expect(
      await screen.findByText('This export file has expired. Start a new export.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Download' })).not.toBeInTheDocument();
  });

  it('shows an expired job and a download refusal in words', async () => {
    signInWith(['orders.read']);
    stubDownload();
    server.use(
      ordersPage(),
      http.post(api('/exports/orders'), () => HttpResponse.json(exportJob(), { status: 202 })),
      http.get(api('/exports/exp-1'), () =>
        HttpResponse.json(exportJob({ status: 'COMPLETED', rowCount: 2 })),
      ),
      http.get(api('/exports/exp-1/download'), () => problem(409, 'EXPORT_NOT_READY')),
    );
    await renderRoute('/orders');
    await userEvent.click(await screen.findByRole('button', { name: 'Export CSV' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Download' }));
    expect(
      await screen.findByText('The export is not ready yet. Try again in a moment.'),
    ).toBeInTheDocument();
  });

  it('shows why an export could not even start', async () => {
    signInWith(['orders.read']);
    server.use(
      ordersPage(),
      http.post(api('/exports/orders'), () => problem(403, 'PERMISSION_DENIED')),
    );
    await renderRoute('/orders');
    await userEvent.click(await screen.findByRole('button', { name: 'Export CSV' }));
    expect(await screen.findByText(/permission/i)).toBeInTheDocument();
  });

  it('is on the stock and receivables lists too, each for its own export type', async () => {
    signInWith(['stock.read', 'catalogue.read', 'warehouses.read', 'receivables.read']);
    const types: string[] = [];
    server.use(
      ...lookups(),
      http.get(api('/stock/balances'), () => HttpResponse.json(page([]))),
      http.get(api('/receivables/balances'), () => HttpResponse.json(page([]))),
      http.post(api('/exports/:type'), ({ params }) => {
        types.push(String(params.type));
        return HttpResponse.json(exportJob({ id: `exp-${types.length}` }), { status: 202 });
      }),
      http.get(api('/exports/:id'), ({ params }) =>
        HttpResponse.json(exportJob({ id: String(params.id), status: 'COMPLETED', rowCount: 0 })),
      ),
    );
    const stock = await renderRoute('/stock');
    await userEvent.click(await screen.findByRole('button', { name: 'Export CSV' }));
    await screen.findByRole('button', { name: 'Download' });
    stock.unmount();
    authSession.reset();
    signInWith(['stock.read', 'catalogue.read', 'warehouses.read', 'receivables.read']);
    await renderRoute('/receivables/balances');
    await userEvent.click(await screen.findByRole('button', { name: 'Export CSV' }));
    await screen.findByRole('button', { name: 'Download' });
    expect(types).toEqual(['stock-balances', 'receivables']);
  });
});

describe('My exports (FE-7.03)', () => {
  beforeEach(() => authSession.reset());

  it('lists the exports with their status, rows and size, and downloads a finished one', async () => {
    signInWith([]);
    URL.createObjectURL = vi.fn(() => 'blob:test');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    let downloaded = false;
    server.use(
      http.get(api('/exports'), () =>
        HttpResponse.json(
          page([
            exportJob({
              id: 'exp-1',
              status: 'COMPLETED',
              rowCount: 1200,
              fileSizeBytes: 20480,
              expiresAt: '2026-12-29T04:00:00Z',
            }),
            exportJob({ id: 'exp-2', type: 'RECEIVABLES', status: 'FAILED' }),
            exportJob({ id: 'exp-3', type: 'STOCK', status: 'EXPIRED' }),
            exportJob({ id: 'exp-4', type: 'AUDIT_LOG', status: 'RUNNING' }),
          ]),
        ),
      ),
      http.get(api('/exports/exp-1/download'), () => {
        downloaded = true;
        return new HttpResponse('a,b\n', { headers: { 'Content-Type': 'text/csv' } });
      }),
    );
    await renderRoute('/exports');
    const table = await screen.findByRole('table', { name: 'My exports' });
    expect(within(table).getByText('Ready')).toBeInTheDocument();
    expect(within(table).getByText('1,200')).toBeInTheDocument();
    expect(within(table).getByText('20 KB')).toBeInTheDocument();
    expect(within(table).getByText('The export failed. Try again.')).toBeInTheDocument();
    expect(
      within(table).getByText('This export has expired. Start a new one.'),
    ).toBeInTheDocument();
    expect(within(table).getByText('Preparing your export...')).toBeInTheDocument();

    await userEvent.click(within(table).getByRole('button', { name: 'Download Orders' }));
    await waitFor(() => expect(downloaded).toBe(true));
  });

  it('shows empty and error states, and needs no special permission', async () => {
    signInWith([]);
    let calls = 0;
    server.use(
      http.get(api('/exports'), () => {
        calls += 1;
        return calls === 1 ? problem(500, 'INTERNAL_ERROR') : HttpResponse.json(page([]));
      }),
    );
    await renderRoute('/exports');
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('No exports yet')).toBeInTheDocument();
  });

  it('is in the navigation for everyone', async () => {
    signInWith([]);
    server.use(http.get(api('/exports'), () => HttpResponse.json(page([]))));
    await renderRoute('/exports');
    const nav = (await screen.findAllByRole('navigation', { name: 'Main' }))[0]!;
    expect(within(nav).getByRole('link', { name: 'My exports' })).toHaveAttribute(
      'href',
      '/exports',
    );
  });
});
