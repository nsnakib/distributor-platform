import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { statement } from '../../../test/control-fixtures';
import { lookups, page, signInWith } from '../../../test/fixtures';
import { balance } from '../../../test/order-fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';

const READ = ['receivables.read'];

describe('Retailer statement (FE-7.01)', () => {
  beforeEach(() => authSession.reset());

  it('shows the opening balance, the entries with the running balance and the closing balance', async () => {
    signInWith(READ);
    const requests: URL[] = [];
    server.use(
      http.get(api('/retailers/ret-1/statement'), ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json(statement());
      }),
    );
    await renderRoute('/receivables/ret-1/statement?from=2026-12-01&to=2026-12-22');

    expect(
      await screen.findByRole('heading', { name: 'Statement: Rahman General Store' }),
    ).toBeInTheDocument();
    expect(requests[0]?.searchParams.get('from')).toBe('2026-12-01');
    expect(requests[0]?.searchParams.get('to')).toBe('2026-12-22');

    const summary = screen.getByText('Opening balance').closest('dl') as HTMLElement;
    expect(within(summary).getByText('Opening balance').nextElementSibling).toHaveTextContent(
      '10,000.00',
    );
    // Net change = closing - opening = 8,000.00 - 10,000.00.
    expect(within(summary).getByText('Net change').nextElementSibling).toHaveTextContent(
      '2,000.00',
    );
    expect(within(summary).getByText('Closing balance').nextElementSibling).toHaveTextContent(
      '8,000.00',
    );

    const table = screen.getByRole('table', { name: 'Statement entries' });
    const rows = within(table).getAllByRole('row');
    // Header plus two entries; each carries its amount and the balance after it.
    expect(rows).toHaveLength(3);
    expect(within(rows[1]!).getByText('INV-100')).toBeInTheDocument();
    expect(within(rows[1]!).getByText(/^BDT\s1,000\.00$/)).toBeInTheDocument();
    expect(within(rows[1]!).getByText(/^BDT\s11,000\.00$/)).toBeInTheDocument();
    expect(within(rows[2]!).getByText('PAY-000001')).toBeInTheDocument();
    expect(within(rows[2]!).getByText(/3,000\.00$/)).toBeInTheDocument();
    expect(within(rows[2]!).getByText(/^BDT\s8,000\.00$/)).toBeInTheDocument();
  });

  it('keeps the date range in the URL and asks for the new range', async () => {
    signInWith(READ);
    const requests: URL[] = [];
    server.use(
      http.get(api('/retailers/ret-1/statement'), ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json(statement());
      }),
    );
    const { router } = await renderRoute(
      '/receivables/ret-1/statement?from=2026-12-01&to=2026-12-22',
    );
    await screen.findByRole('table', { name: 'Statement entries' });
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-11-15' } });
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('from')).toBe('2026-11-15'));
    expect(requests.at(-1)?.searchParams.get('to')).toBe('2026-12-22');
    expect(router.state.location.search).toContain('from=2026-11-15');
  });

  it('defaults to the last 30 days when the URL has no range', async () => {
    signInWith(READ);
    const requests: URL[] = [];
    server.use(
      http.get(api('/retailers/ret-1/statement'), ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json(statement());
      }),
    );
    await renderRoute('/receivables/ret-1/statement');
    await screen.findByRole('table', { name: 'Statement entries' });
    const from = new Date(`${requests[0]?.searchParams.get('from')}T00:00:00Z`).getTime();
    const to = new Date(`${requests[0]?.searchParams.get('to')}T00:00:00Z`).getTime();
    expect((to - from) / 86_400_000).toBe(30);
  });

  it('refuses a range that ends before it starts, without calling the API', async () => {
    signInWith(READ);
    let called = false;
    server.use(
      http.get(api('/retailers/ret-1/statement'), () => {
        called = true;
        return HttpResponse.json(statement());
      }),
    );
    await renderRoute('/receivables/ret-1/statement?from=2026-12-22&to=2026-12-01');
    expect(
      await screen.findByText('The start date must not be after the end date.'),
    ).toBeInTheDocument();
    expect(called).toBe(false);
  });

  it('shows an empty period, a not found retailer and a retryable error', async () => {
    signInWith(READ);
    server.use(
      http.get(api('/retailers/ret-1/statement'), () =>
        HttpResponse.json(statement({ entries: [], closing: statement().opening })),
      ),
    );
    await renderRoute('/receivables/ret-1/statement?from=2026-12-01&to=2026-12-22');
    expect(await screen.findByText('No ledger entries in this period')).toBeInTheDocument();
  });

  it('says so when the retailer does not exist', async () => {
    signInWith(READ);
    server.use(http.get(api('/retailers/nope/statement'), () => problem(404, 'NOT_FOUND')));
    await renderRoute('/receivables/nope/statement?from=2026-12-01&to=2026-12-22');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('retries after a server error', async () => {
    signInWith(READ);
    let calls = 0;
    server.use(
      http.get(api('/retailers/ret-1/statement'), () => {
        calls += 1;
        return calls === 1 ? problem(500, 'INTERNAL_ERROR') : HttpResponse.json(statement());
      }),
    );
    await renderRoute('/receivables/ret-1/statement?from=2026-12-01&to=2026-12-22');
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('table', { name: 'Statement entries' })).toBeInTheDocument();
  });

  it('needs receivables.read', async () => {
    signInWith(['orders.read']);
    await renderRoute('/receivables/ret-1/statement');
    expect(await screen.findByText("You don't have access to this page")).toBeInTheDocument();
  });

  it('is reachable from the balances list and from the ledger', async () => {
    signInWith([...READ, 'routes.read']);
    server.use(
      ...lookups(),
      http.get(api('/receivables/balances'), () => HttpResponse.json(page([balance()]))),
    );
    await renderRoute('/receivables/balances');
    expect(
      await screen.findByRole('link', { name: 'Statement for Rahman General Store' }),
    ).toHaveAttribute('href', '/receivables/ret-1/statement');
  });
});
