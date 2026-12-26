import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checklist, dashboard } from '../../../test/control-fixtures';
import { lookups, signInWith, warehouse } from '../../../test/fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';

const OWNER = [
  'dashboard.read',
  'orders.read',
  'receivables.read',
  'discrepancies.read',
  'stock.read',
  'warehouses.read',
];

describe('Owner dashboard (FE-7.03)', () => {
  beforeEach(() => authSession.reset());
  afterEach(() => vi.useRealTimers());

  const summary = (handler = () => HttpResponse.json(dashboard())) =>
    http.get(api('/dashboard/summary'), handler);

  it('shows the key figures, pending work and low stock', async () => {
    signInWith(OWNER);
    server.use(...lookups(), summary());
    await renderRoute('/');

    expect(await screen.findByTestId('kpi-ordersToday')).toHaveTextContent('16');
    expect(screen.getByTestId('kpi-deliveredToday')).toHaveTextContent('3');
    expect(screen.getByTestId('kpi-onHold')).toHaveTextContent('2');
    expect(screen.getByTestId('kpi-openDiscrepancies')).toHaveTextContent('7');
    expect(screen.getByTestId('kpi-outstanding')).toHaveTextContent(/987,654\.00/);
    expect(screen.getByText('14 retailers owe money')).toBeInTheDocument();
    expect(screen.getByTestId('kpi-overLimit')).toHaveTextContent('2');
    expect(screen.getByTestId('kpi-paymentsToVerify')).toHaveTextContent('5');
    expect(screen.getByText(/12,500\.00/)).toBeInTheDocument();

    const low = screen.getByRole('table', { name: 'Low stock' });
    expect(within(low).getByRole('link', { name: 'Cola 250 ml' })).toHaveAttribute(
      'href',
      '/stock?q=COLA-250&warehouseId=wh-1',
    );
    expect(within(low).getByText('Dhaka Central')).toBeInTheDocument();
    expect(within(low).getByText('8')).toBeInTheDocument();
  });

  it('links each pending-work count to the page that handles it', async () => {
    signInWith(OWNER);
    server.use(...lookups(), summary());
    await renderRoute('/');
    await screen.findByTestId('kpi-ordersToday');
    expect(screen.getByTestId('pending-paymentsToVerify')).toHaveTextContent('5');
    expect(screen.getByTestId('pending-receivableAdjustments')).toHaveTextContent('3');
    const link = (name: string) => screen.getByRole('link', { name });
    expect(link('Payments to verify')).toHaveAttribute(
      'href',
      '/payments?status=PENDING_VERIFICATION',
    );
    expect(link('Balance adjustments to approve')).toHaveAttribute(
      'href',
      '/receivables/adjustments?status=PENDING',
    );
    expect(link('Open discrepancies')).toHaveAttribute('href', '/discrepancies?status=OPEN');
    // Returns need orders.read here, which this user has; stock adjustments need stock.read.
    expect(link('Returns to decide')).toHaveAttribute('href', '/returns?status=REQUESTED');
  });

  it('does not link counts the user cannot open', async () => {
    signInWith(['dashboard.read']);
    server.use(summary());
    await renderRoute('/');
    await screen.findByTestId('kpi-ordersToday');
    expect(screen.queryByRole('link', { name: 'Payments to verify' })).not.toBeInTheDocument();
    expect(screen.getByText('Payments to verify', { selector: 'span' })).toBeInTheDocument();
  });

  it('loads the orders-by-status chart lazily and describes it for screen readers', async () => {
    signInWith(OWNER);
    server.use(...lookups(), summary());
    await renderRoute('/');
    const chart = await screen.findByRole('img', { name: 'Orders by status' });
    expect(chart).toHaveAccessibleDescription('Submitted: 4, Accepted: 9, Delivered: 3');
    const table = screen.getByRole('table', { name: 'Orders by status' });
    expect(within(table).getByRole('row', { name: /Accepted 9/ })).toBeInTheDocument();
  });

  it('says so when there are no orders', async () => {
    signInWith(OWNER);
    server.use(
      ...lookups(),
      summary(() => HttpResponse.json(dashboard({ ordersByStatus: [], lowStock: [] }))),
    );
    await renderRoute('/');
    expect(await screen.findByText('No orders yet.')).toBeInTheDocument();
    expect(screen.getByText('No product is running low.')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Orders by status' })).not.toBeInTheDocument();
  });

  it('keeps the warehouse filter in the URL and sends it to the API', async () => {
    signInWith(OWNER);
    const requests: URL[] = [];
    server.use(
      ...lookups({ warehouses: [warehouse(), warehouse({ id: 'wh-2', name: 'Khulna Depot' })] }),
      http.get(api('/dashboard/summary'), ({ request }) => {
        requests.push(new URL(request.url));
        return HttpResponse.json(dashboard());
      }),
    );
    const { router } = await renderRoute('/');
    await screen.findByTestId('kpi-ordersToday');
    await screen.findByRole('option', { name: 'Khulna Depot' });
    await userEvent.selectOptions(screen.getByLabelText('Warehouse'), 'Khulna Depot');
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('warehouseId')).toBe('wh-2'));
    expect(router.state.location.search).toContain('warehouseId=wh-2');
  });

  it('refreshes by itself every 60 seconds', async () => {
    signInWith(OWNER);
    let calls = 0;
    server.use(
      ...lookups(),
      summary(() => {
        calls += 1;
        return HttpResponse.json(
          dashboard({ throughput: { ordersToday: 10 + calls, deliveredToday: 0 } }),
        );
      }),
    );
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await renderRoute('/');
    expect(await screen.findByTestId('kpi-ordersToday')).toHaveTextContent('11');
    await vi.advanceTimersByTimeAsync(61_000);
    await waitFor(() => expect(screen.getByTestId('kpi-ordersToday')).toHaveTextContent('12'));
  });

  it('refreshes on demand', async () => {
    signInWith(OWNER);
    let calls = 0;
    server.use(
      ...lookups(),
      summary(() => {
        calls += 1;
        return HttpResponse.json(
          dashboard({ throughput: { ordersToday: 20 + calls, deliveredToday: 0 } }),
        );
      }),
    );
    await renderRoute('/');
    expect(await screen.findByTestId('kpi-ordersToday')).toHaveTextContent('21');
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(screen.getByTestId('kpi-ordersToday')).toHaveTextContent('22'));
  });

  it('shows a loading state, then an error with retry', async () => {
    signInWith(OWNER);
    let calls = 0;
    server.use(
      ...lookups(),
      summary(() => {
        calls += 1;
        return calls === 1 ? problem(500, 'INTERNAL_ERROR') : HttpResponse.json(dashboard());
      }),
    );
    await renderRoute('/');
    expect(await screen.findByText('Loading the dashboard')).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByTestId('kpi-ordersToday')).toBeInTheDocument();
  });

  it('does not ask for the dashboard without dashboard.read', async () => {
    signInWith(['orders.read']);
    let called = false;
    server.use(
      summary(() => {
        called = true;
        return HttpResponse.json(dashboard());
      }),
    );
    await renderRoute('/');
    expect(await screen.findByText('Your roles')).toBeInTheDocument();
    expect(screen.queryByText('Today at a glance')).not.toBeInTheDocument();
    expect(called).toBe(false);
  });
});

describe('Onboarding banner on the home page (FE-7.04)', () => {
  beforeEach(() => authSession.reset());

  it('shows Owners how far setup is until they are live, and links to the checklist', async () => {
    signInWith(['settings.read'], ['OWNER']);
    server.use(
      http.get(api('/onboarding'), () => HttpResponse.json(checklist({ readyToGoLive: false }))),
    );
    await renderRoute('/');
    expect(await screen.findByText('Finish setting up')).toBeInTheDocument();
    expect(screen.getByText('5 of 5 required steps are done.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open checklist' })).toHaveAttribute(
      'href',
      '/onboarding',
    );
  });

  it('can be dismissed and stays dismissed', async () => {
    signInWith(['settings.read'], ['OWNER']);
    server.use(http.get(api('/onboarding'), () => HttpResponse.json(checklist())));
    const view = await renderRoute('/');
    await userEvent.click(await screen.findByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText('Finish setting up')).not.toBeInTheDocument();
    view.unmount();
    authSession.reset();
    signInWith(['settings.read'], ['OWNER']);
    await renderRoute('/');
    await screen.findByText('Your roles');
    expect(screen.queryByText('Finish setting up')).not.toBeInTheDocument();
  });

  it('is gone once the business is live', async () => {
    signInWith(['settings.read'], ['OWNER']);
    server.use(
      http.get(api('/onboarding'), () =>
        HttpResponse.json(checklist({ live: true, goLiveDate: '2026-12-01' })),
      ),
    );
    await renderRoute('/');
    await screen.findByText('Your roles');
    expect(screen.queryByText('Finish setting up')).not.toBeInTheDocument();
  });

  it('is only for Owners', async () => {
    signInWith(['settings.read'], ['SALES_REP']);
    let called = false;
    server.use(
      http.get(api('/onboarding'), () => {
        called = true;
        return HttpResponse.json(checklist());
      }),
    );
    await renderRoute('/');
    await screen.findByText('Your roles');
    expect(screen.queryByText('Finish setting up')).not.toBeInTheDocument();
    expect(called).toBe(false);
  });
});
