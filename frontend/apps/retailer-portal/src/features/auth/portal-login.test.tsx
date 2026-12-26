import { authSession } from '@distributor/api-client';
import {
  api,
  portalMeFixture,
  problem,
  sessionFixture,
  sessionUser,
} from '@distributor/api-client/testing';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderRoute } from '../../../test/render';
import { server } from '../../../test/setup';

const challenge = () => ({
  challengeId: '0193e0c0-0000-7000-8000-000000000001',
  expiresAt: new Date(Date.now() + 300_000).toISOString(),
  resendAvailableAt: new Date(Date.now() + 60_000).toISOString(),
});

describe('Retailer portal phone + OTP login', () => {
  beforeEach(async () => {
    authSession.reset();
    await authSession.restore();
  });

  it('redirects anonymous visitors to /login', async () => {
    const { location } = await renderRoute('/');
    await waitFor(() => expect(location().pathname).toBe('/login'));
  });

  it('validates the phone number before calling the API', async () => {
    const request = vi.fn(() => HttpResponse.json(challenge(), { status: 202 }));
    server.use(http.post(api('/portal/auth/otp/request'), request));
    await renderRoute('/login');

    await userEvent.type(await screen.findByLabelText('Phone number'), '01711');
    await userEvent.click(screen.getByRole('button', { name: 'Send code' }));

    expect(
      await screen.findByText(
        'Enter a valid phone number in international format, e.g. +8801711000000.',
      ),
    ).toBeInTheDocument();
    expect(request).not.toHaveBeenCalled();
  });

  it('signs in with the code and shows the home page with the shop and distributor names', async () => {
    server.use(
      http.get(api('/portal/me'), () => HttpResponse.json(portalMeFixture())),
      http.post(api('/portal/auth/otp/request'), () =>
        HttpResponse.json(challenge(), { status: 202 }),
      ),
      http.post(api('/portal/auth/otp/verify'), () =>
        HttpResponse.json(
          sessionFixture({
            user: sessionUser({
              displayName: 'Rahman Store',
              userType: 'RETAILER',
              roles: ['RETAILER_USER'],
            }),
          }),
        ),
      ),
    );
    await renderRoute('/login');

    await userEvent.type(await screen.findByLabelText('Phone number'), '+8801711000000');
    await userEvent.click(screen.getByRole('button', { name: 'Send code' }));
    await userEvent.type(await screen.findByLabelText('6-digit code'), '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Verify and sign in' }));

    expect(await screen.findByRole('heading', { name: 'Hello, Rahman Store' })).toBeInTheDocument();
    expect(
      await screen.findByText('Shopping at Rahman General Store, supplied by Demo Distribution.'),
    ).toBeInTheDocument();
  });

  it('keeps the greeting when the shop details cannot be loaded', async () => {
    server.use(
      http.get(api('/portal/me'), () => problem(500, 'INTERNAL_ERROR')),
      http.post(api('/portal/auth/otp/request'), () =>
        HttpResponse.json(challenge(), { status: 202 }),
      ),
      http.post(api('/portal/auth/otp/verify'), () =>
        HttpResponse.json(sessionFixture({ user: sessionUser({ displayName: 'Rahman Store' }) })),
      ),
    );
    await renderRoute('/login');
    await userEvent.type(await screen.findByLabelText('Phone number'), '+8801711000000');
    await userEvent.click(screen.getByRole('button', { name: 'Send code' }));
    await userEvent.type(await screen.findByLabelText('6-digit code'), '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Verify and sign in' }));

    expect(await screen.findByRole('heading', { name: 'Hello, Rahman Store' })).toBeInTheDocument();
    expect(screen.getByText("You're signed in to this shop.")).toBeInTheDocument();
  });

  it('goes back to phone entry after too many wrong codes', async () => {
    server.use(
      http.post(api('/portal/auth/otp/request'), () =>
        HttpResponse.json(challenge(), { status: 202 }),
      ),
      http.post(api('/portal/auth/otp/verify'), () => problem(429, 'OTP_TOO_MANY_ATTEMPTS')),
    );
    const { location } = await renderRoute('/login');

    await userEvent.type(await screen.findByLabelText('Phone number'), '+8801711000000');
    await userEvent.click(screen.getByRole('button', { name: 'Send code' }));
    await userEvent.type(await screen.findByLabelText('6-digit code'), '000000');
    await userEvent.click(screen.getByRole('button', { name: 'Verify and sign in' }));

    await waitFor(() => expect(location().pathname).toBe('/login'));
    expect(
      await screen.findByText('Too many wrong codes. Request a new code.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Phone number')).toHaveValue('+8801711000000');
  });
});
