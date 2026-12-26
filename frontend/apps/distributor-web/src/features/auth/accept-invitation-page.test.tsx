import { authSession } from '@distributor/api-client';
import { api, meFixture, problem, sessionFixture } from '@distributor/api-client/testing';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';

const TOKEN = 'tok_0123456789abcdefghij';

const preview = (loginMethod: 'EMAIL_PASSWORD' | 'PHONE_OTP') => ({
  tenantName: 'Demo Distribution',
  loginMethod,
  roles: ['WAREHOUSE_STAFF'],
  name: 'Jamal',
  ...(loginMethod === 'PHONE_OTP' ? { phone: '+8801711000000' } : { email: 'jamal@example.com' }),
  expiresAt: '2026-12-20T10:00:00Z',
});

describe('Accept invitation (FE-1.01)', () => {
  beforeEach(async () => {
    authSession.reset();
    await authSession.restore();
    window.history.replaceState(null, '', `/invite#token=${TOKEN}`);
  });

  it('reads the token from the fragment, then signs in EMAIL_PASSWORD invitees (200)', async () => {
    let accepted: unknown;
    let previewRequest: { url: string; body: unknown } | undefined;
    server.use(
      http.post(api('/auth/invitations/preview'), async ({ request }) => {
        previewRequest = { url: request.url, body: await request.json() };
        return (previewRequest.body as { token?: string }).token === TOKEN
          ? HttpResponse.json(preview('EMAIL_PASSWORD'))
          : problem(400, 'INVITATION_INVALID');
      }),
      http.post(api('/auth/invitations/accept'), async ({ request }) => {
        accepted = await request.json();
        return HttpResponse.json(sessionFixture());
      }),
      http.get(api('/me'), () => HttpResponse.json(meFixture())),
    );
    const { router } = await renderRoute('/invite');

    expect(
      await screen.findByRole('heading', { name: 'Join Demo Distribution' }),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe('');
    // Contract change: the token travels in the JSON body, never in the URL.
    expect(previewRequest?.body).toEqual({ token: TOKEN });
    expect(previewRequest?.url).not.toContain(TOKEN);
    await userEvent.type(screen.getByLabelText('Choose a password'), 'long enough pw');
    await userEvent.type(screen.getByLabelText('Confirm password'), 'long enough pw');
    await userEvent.click(screen.getByRole('button', { name: 'Accept invitation' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(accepted).toEqual({ token: TOKEN, name: 'Jamal', password: 'long enough pw' });
    expect(authSession.getSnapshot().status).toBe('authenticated');
  });

  it('sends PHONE_OTP invitees (204) to phone sign-in', async () => {
    server.use(
      http.post(api('/auth/invitations/preview'), () => HttpResponse.json(preview('PHONE_OTP'))),
      http.post(api('/auth/invitations/accept'), () => new HttpResponse(null, { status: 204 })),
    );
    const { router } = await renderRoute('/invite');

    await userEvent.click(await screen.findByRole('button', { name: 'Accept invitation' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/login/phone'));
    expect(
      await screen.findByText('Your account is ready. Sign in with a code sent to your phone.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Phone number')).toHaveValue('+8801711000000');
  });

  it('explains an expired invitation', async () => {
    server.use(
      http.post(api('/auth/invitations/preview'), () => problem(410, 'INVITATION_EXPIRED')),
    );
    await renderRoute('/invite');

    expect(
      await screen.findByText('This invitation no longer works. Ask your Owner to send a new one.'),
    ).toBeInTheDocument();
  });
});
