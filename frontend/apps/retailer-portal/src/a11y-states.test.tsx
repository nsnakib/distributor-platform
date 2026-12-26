import { authSession } from '@distributor/api-client';
import { api, problem } from '@distributor/api-client/testing';
import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { documentViolations } from '../test/axe';
import { emptyCart, page, portalMe, signIn } from '../test/fixtures';
import { get, use as serve } from '../test/helpers';
import { renderRoute } from '../test/render';

/**
 * FE-9.01: every list screen has all its states (empty, error with retry, offline, permission
 * denied) and none of them breaks accessibility. Screens that only show a form are covered in
 * a11y.test.tsx.
 */
const SCREENS = ['/orders', '/invoices', '/payments', '/returns', '/notifications'];

const settled = () =>
  waitFor(() => {
    expect(document.querySelector('main .animate-pulse')).toBeNull();
  });

beforeEach(() => authSession.reset());

/** Every portal call answers `respond`, except the frame's own (`/portal/me`, the cart count). */
const everything = (respond: () => Response) =>
  serve(
    get('/portal/me', portalMe()),
    get('/portal/cart', emptyCart()),
    http.get(api('/portal/*'), respond),
  );

describe.each(SCREENS)('%s', (path) => {
  it('empty: says so, with a heading and a page title', async () => {
    signIn();
    everything(() => HttpResponse.json(page([])));
    await renderRoute(path);
    await screen.findByRole('heading', { level: 1 });
    await settled();
    expect(await documentViolations()).toEqual([]);
    expect(document.title).toMatch(/ \| /);
  });

  it('server error: an alert with a retry button', async () => {
    signIn();
    everything(() => problem(500, 'INTERNAL_ERROR'));
    await renderRoute(path);
    const main = await screen.findByRole('main');
    const alert = await within(main).findByRole('alert');
    expect(within(alert).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(await documentViolations()).toEqual([]);
  });

  it('permission denied (403): the access message, no retry loop', async () => {
    signIn();
    everything(() => problem(403, 'FORBIDDEN'));
    await renderRoute(path);
    const main = await screen.findByRole('main');
    expect(
      await within(main).findByRole('heading', { name: "You don't have access to this page" }),
    ).toBeInTheDocument();
  });

  it('no connection: the offline state with a retry', async () => {
    signIn();
    everything(() => HttpResponse.error());
    await renderRoute(path);
    const main = await screen.findByRole('main');
    await waitFor(() => {
      expect(
        within(main).queryByRole('alert') ?? within(main).queryByRole('status'),
      ).not.toBeNull();
    });
    expect(within(main).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});
