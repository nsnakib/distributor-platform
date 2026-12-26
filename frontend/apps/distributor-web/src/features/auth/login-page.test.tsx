import { authSession, type LoginRequest } from '@distributor/api-client';
import { api, meFixture, problem, sessionFixture } from '@distributor/api-client/testing';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';

describe('Staff login (FE-1.01)', () => {
  beforeEach(async () => {
    authSession.reset();
    await authSession.restore(); // no refresh cookie → anonymous, no API call
  });

  it('validates required fields and email format before calling the API', async () => {
    const login = vi.fn(() => HttpResponse.json(sessionFixture()));
    server.use(http.post(api('/auth/login'), login));
    await renderRoute('/login');

    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(await screen.findAllByText('This field is required.')).toHaveLength(2);
    expect(screen.getByRole('textbox', { name: 'Email' })).toHaveAttribute('aria-invalid', 'true');

    await userEvent.type(screen.getByRole('textbox', { name: 'Email' }), 'not-an-email');
    await userEvent.type(screen.getByLabelText('Password'), 'secret');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
    expect(login).not.toHaveBeenCalled();
  });

  it('signs in, keeps the token in memory only and continues to ?next=', async () => {
    let body: LoginRequest | undefined;
    server.use(
      http.post(api('/auth/login'), async ({ request }) => {
        body = (await request.json()) as LoginRequest;
        return HttpResponse.json(sessionFixture({ accessToken: 'fresh-token' }));
      }),
      http.get(api('/me'), () => HttpResponse.json(meFixture({ permissions: ['users.read'] }))),
      http.get(api('/users'), () =>
        HttpResponse.json({
          items: [
            {
              id: '0193e0a2-0000-7000-8000-000000000002',
              displayName: 'Karim Ahmed',
              email: 'karim@example.com',
              loginMethod: 'EMAIL_PASSWORD',
              status: 'ACTIVE',
              roles: ['SALES_REP'],
              createdAt: '2026-12-01T10:00:00Z',
              version: 3,
            },
          ],
          nextCursor: null,
        }),
      ),
    );
    const { router } = await renderRoute('/login?next=%2Fsettings%2Fusers');

    await userEvent.type(
      await screen.findByRole('textbox', { name: 'Email' }),
      ' rahim@example.com ',
    );
    await userEvent.type(screen.getByLabelText('Password'), 'correct horse');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('link', { name: 'Karim Ahmed' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/settings/users');
    expect(body).toEqual({ email: 'rahim@example.com', password: 'correct horse' });
    expect(authSession.peekAccessToken()).toBe('fresh-token');
    expect(JSON.stringify({ ...window.localStorage })).not.toContain('fresh-token');
  });

  it('shows one message for wrong credentials (no account enumeration)', async () => {
    server.use(http.post(api('/auth/login'), () => problem(401, 'AUTH_INVALID_CREDENTIALS')));
    await renderRoute('/login');

    await userEvent.type(
      await screen.findByRole('textbox', { name: 'Email' }),
      'rahim@example.com',
    );
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is not right.');
    expect(authSession.getSnapshot().status).toBe('anonymous');
  });

  it('shows the lockout countdown from Retry-After', async () => {
    server.use(
      http.post(api('/auth/login'), () =>
        problem(423, 'AUTH_ACCOUNT_LOCKED', {}, { 'Retry-After': '900' }),
      ),
    );
    await renderRoute('/login');

    await userEvent.type(
      await screen.findByRole('textbox', { name: 'Email' }),
      'rahim@example.com',
    );
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Try again in 15 min');
  });

  it('phone sign-in: requests a code, then verifies it (D46)', async () => {
    const now = Date.now();
    server.use(
      http.post(api('/auth/otp/request'), () =>
        HttpResponse.json(
          {
            challengeId: '0193e0c0-0000-7000-8000-000000000009',
            expiresAt: new Date(now + 300_000).toISOString(),
            resendAvailableAt: new Date(now + 60_000).toISOString(),
          },
          { status: 202 },
        ),
      ),
      http.post(api('/auth/otp/verify'), async ({ request }) => {
        const { code } = (await request.json()) as { code: string };
        return code === '482913'
          ? HttpResponse.json(sessionFixture())
          : problem(401, 'OTP_INVALID', { data: { attemptsRemaining: 4 } });
      }),
      http.get(api('/me'), () => HttpResponse.json(meFixture())),
    );
    const { router } = await renderRoute('/login/phone');

    await userEvent.type(await screen.findByLabelText('Phone number'), '+880 1711-000000');
    await userEvent.click(screen.getByRole('button', { name: 'Send code' }));

    const code = await screen.findByLabelText('6-digit code');
    expect(screen.getByRole('button', { name: /You can request a new code in/ })).toBeDisabled();
    await userEvent.type(code, '111111');
    await userEvent.click(screen.getByRole('button', { name: 'Verify and sign in' }));
    expect(await screen.findByText('That code is not right. 4 tries left.')).toBeInTheDocument();

    await userEvent.clear(code);
    // Bengali digits are accepted and normalised (UX 8.2).
    await userEvent.type(code, '৪৮২৯১৩');
    await userEvent.click(screen.getByRole('button', { name: 'Verify and sign in' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(authSession.getSnapshot().status).toBe('authenticated');
  });
});
