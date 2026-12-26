import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { checklist, onboardingStep } from '../../../test/control-fixtures';
import { signInWith } from '../../../test/fixtures';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';
import { missingStepsOf } from './onboarding-config';

const VIEW = [
  'settings.read',
  'warehouses.read',
  'catalogue.read',
  'pricing.read',
  'routes.read',
  'retailers.read',
  'users.read',
  'imports.opening-stock',
  'imports.opening-balances',
];
const MANAGE = [...VIEW, 'settings.manage'];

describe('missingStepsOf', () => {
  it('keeps only known step keys from the refusal data', () => {
    expect(missingStepsOf({ missingSteps: ['WAREHOUSE', 'NOPE', 3, 'RETAILERS'] })).toEqual([
      'WAREHOUSE',
      'RETAILERS',
    ]);
    expect(missingStepsOf({})).toEqual([]);
    expect(missingStepsOf(undefined)).toEqual([]);
  });
});

describe('Onboarding wizard (FE-7.04)', () => {
  beforeEach(() => authSession.reset());

  const blocked = () =>
    checklist({
      readyToGoLive: false,
      steps: [
        onboardingStep({ key: 'WAREHOUSE' }),
        onboardingStep({ key: 'PRODUCTS', done: false, count: 0 }),
        onboardingStep({ key: 'PRICE_LIST', done: false, count: 0 }),
        onboardingStep({ key: 'ROUTES' }),
        onboardingStep({ key: 'RETAILERS' }),
        onboardingStep({ key: 'TEAM', required: false, done: false, count: 0 }),
        onboardingStep({ key: 'OPENING_STOCK', required: false, done: false, count: 0 }),
        onboardingStep({ key: 'OPENING_BALANCES', required: false, done: false, count: 0 }),
      ],
    });

  it('lists every step with done and required badges and deep links to the page that completes it', async () => {
    signInWith(MANAGE);
    server.use(http.get(api('/onboarding'), () => HttpResponse.json(blocked())));
    await renderRoute('/onboarding');

    const list = await screen.findByRole('list', { name: 'Setup checklist' });
    expect(screen.getByText('3 of 5 required steps done')).toBeInTheDocument();
    const steps = within(list).getAllByRole('listitem');
    expect(steps).toHaveLength(8);

    const warehouse = within(steps[0]!);
    expect(warehouse.getByText('Add a warehouse')).toBeInTheDocument();
    expect(warehouse.getByText('Done')).toBeInTheDocument();
    expect(warehouse.getByText('Required')).toBeInTheDocument();
    expect(warehouse.getByRole('link', { name: 'Review Add a warehouse' })).toHaveAttribute(
      'href',
      '/master/warehouses',
    );
    const products = within(steps[1]!);
    expect(products.getByText('To do')).toBeInTheDocument();
    expect(products.getByText('Nothing added yet')).toBeInTheDocument();
    expect(products.getByRole('link', { name: 'Open Add products' })).toHaveAttribute(
      'href',
      '/master/products',
    );
    const stock = within(steps[6]!);
    expect(stock.getByText('Optional')).toBeInTheDocument();
    expect(stock.getByRole('link', { name: 'Open Load opening stock' })).toHaveAttribute(
      'href',
      '/stock/opening-import',
    );
    expect(
      within(steps[7]!).getByRole('link', { name: 'Open Load opening balances' }),
    ).toHaveAttribute('href', '/receivables/opening-balances');
    expect(within(steps[3]!).getByRole('link', { name: 'Review Add routes' })).toHaveAttribute(
      'href',
      '/master/routes',
    );
    expect(within(steps[5]!).getByRole('link', { name: 'Open Invite your team' })).toHaveAttribute(
      'href',
      '/settings/users',
    );
  });

  it('keeps Go live disabled while a required step is missing', async () => {
    signInWith(MANAGE);
    server.use(http.get(api('/onboarding'), () => HttpResponse.json(blocked())));
    await renderRoute('/onboarding');
    expect(await screen.findByText('Finish every required step to go live.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Go live' })).toBeDisabled();
  });

  it('hides a deep link the user may not open', async () => {
    signInWith(['settings.read']);
    server.use(http.get(api('/onboarding'), () => HttpResponse.json(blocked())));
    await renderRoute('/onboarding');
    await screen.findByRole('list', { name: 'Setup checklist' });
    expect(screen.queryByRole('link', { name: /Open Add products/ })).not.toBeInTheDocument();
  });

  it('enables Go live when ready (date defaults to today) and goes live after a confirmation', async () => {
    signInWith(MANAGE);
    let live = false;
    let body: { goLiveDate: string } | undefined;
    let key: string | null = null;
    server.use(
      http.get(api('/onboarding'), () =>
        HttpResponse.json(
          live
            ? checklist({ live: true, goLiveDate: '2026-12-22', readyToGoLive: false })
            : checklist(),
        ),
      ),
      http.post(api('/onboarding/go-live'), async ({ request }) => {
        body = (await request.json()) as typeof body;
        key = request.headers.get('Idempotency-Key');
        live = true;
        return HttpResponse.json(checklist({ live: true, goLiveDate: body?.goLiveDate ?? null }));
      }),
    );
    await renderRoute('/onboarding');
    const date = await screen.findByLabelText('Go-live date');
    expect(date).toHaveValue(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }));
    const button = screen.getByRole('button', { name: 'Go live' });
    expect(button).toBeEnabled();

    await userEvent.click(button);
    const confirm = await screen.findByRole('alertdialog', { name: 'Go live?' });
    expect(within(confirm).getByText(/can no longer be imported/)).toBeInTheDocument();
    await userEvent.click(within(confirm).getByRole('button', { name: 'Go live' }));

    await waitFor(() => expect(body).toBeDefined());
    expect(body?.goLiveDate).toBe(
      new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }),
    );
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    expect(await screen.findByText('You are live')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Go live' })).not.toBeInTheDocument();
  });

  it('sends the date the person chose', async () => {
    signInWith(MANAGE);
    let body: { goLiveDate: string } | undefined;
    server.use(
      http.get(api('/onboarding'), () => HttpResponse.json(checklist())),
      http.post(api('/onboarding/go-live'), async ({ request }) => {
        body = (await request.json()) as typeof body;
        return HttpResponse.json(checklist({ live: true, goLiveDate: '2027-01-01' }));
      }),
    );
    await renderRoute('/onboarding');
    const date = await screen.findByLabelText('Go-live date');
    await userEvent.clear(date);
    await userEvent.type(date, '2027-01-01');
    await userEvent.click(screen.getByRole('button', { name: 'Go live' }));
    await userEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Go live' }),
    );
    await waitFor(() => expect(body).toEqual({ goLiveDate: '2027-01-01' }));
  });

  it('lists the missing steps from a 409 ONBOARDING_INCOMPLETE and links to them', async () => {
    signInWith(MANAGE);
    server.use(
      // The page thinks it is ready (someone else removed a warehouse meanwhile).
      http.get(api('/onboarding'), () => HttpResponse.json(checklist())),
      http.post(api('/onboarding/go-live'), () =>
        problem(409, 'ONBOARDING_INCOMPLETE', {
          data: { missingSteps: ['WAREHOUSE', 'RETAILERS'] },
        }),
      ),
    );
    await renderRoute('/onboarding');
    await userEvent.click(await screen.findByRole('button', { name: 'Go live' }));
    await userEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Go live' }),
    );
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Some required setup steps are not done yet.');
    expect(within(alert).getByRole('link', { name: 'Add a warehouse' })).toHaveAttribute(
      'href',
      '/master/warehouses',
    );
    expect(within(alert).getByRole('link', { name: 'Add retailers' })).toHaveAttribute(
      'href',
      '/master/retailers',
    );
  });

  it('shows the live state, with the date, when the business is already live', async () => {
    signInWith(MANAGE);
    server.use(
      http.get(api('/onboarding'), () =>
        HttpResponse.json(
          checklist({ live: true, goLiveDate: '2026-12-01', readyToGoLive: false }),
        ),
      ),
    );
    await renderRoute('/onboarding');
    expect(await screen.findByText('You are live')).toBeInTheDocument();
    expect(screen.getByText(/went live on/)).toHaveTextContent('Dec 1, 2026');
    expect(screen.queryByRole('button', { name: 'Go live' })).not.toBeInTheDocument();
  });

  it('lets people without settings.manage see the checklist but not go live', async () => {
    signInWith(VIEW);
    server.use(http.get(api('/onboarding'), () => HttpResponse.json(checklist())));
    await renderRoute('/onboarding');
    expect(
      await screen.findByText('Only people who can manage settings can go live.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Go live' })).toBeDisabled();
  });

  it('needs settings.read', async () => {
    signInWith(['orders.read']);
    await renderRoute('/onboarding');
    expect(await screen.findByText("You don't have access to this page")).toBeInTheDocument();
  });

  it('shows an error with retry', async () => {
    signInWith(MANAGE);
    let calls = 0;
    server.use(
      http.get(api('/onboarding'), () => {
        calls += 1;
        return calls === 1 ? problem(500, 'INTERNAL_ERROR') : HttpResponse.json(checklist());
      }),
    );
    await renderRoute('/onboarding');
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('list', { name: 'Setup checklist' })).toBeInTheDocument();
  });
});
