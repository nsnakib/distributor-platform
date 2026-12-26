import { authSession } from '@distributor/api-client';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderRoute } from '../../../test/render';
import { api, get, json, problem, use } from '../../../test/helpers';
import { signIn } from '../../../test/fixtures';

const challenge = (overrides = {}) => ({
  challengeId: '0193e0c0-0000-7000-8000-000000000001',
  expiresAt: new Date(Date.now() + 300_000).toISOString(),
  resendAvailableAt: new Date(Date.now() + 60_000).toISOString(),
  ...overrides,
});

const requestOk = (spy = vi.fn()) =>
  http.post(api('/portal/auth/otp/request'), async ({ request }) => {
    spy(await request.json());
    return HttpResponse.json(challenge(), { status: 202 });
  });

const toVerify = async (path = '/login') => {
  const view = await renderRoute(path);
  await userEvent.type(await screen.findByLabelText('Phone number'), '+8801711000000');
  await userEvent.click(screen.getByRole('button', { name: 'Send code' }));
  await screen.findByLabelText('6-digit code');
  return view;
};

describe('Login: phone step', () => {
  beforeEach(async () => {
    authSession.reset();
    await authSession.restore();
  });

  it('sends the phone number normalised and moves to the code step', async () => {
    const spy = vi.fn();
    use(requestOk(spy));
    const view = await renderRoute('/login');
    await userEvent.type(await screen.findByLabelText('Phone number'), '+880 1711-000000');
    await userEvent.click(screen.getByRole('button', { name: 'Send code' }));
    await waitFor(() => expect(view.location().pathname).toBe('/login/verify'));
    expect(spy).toHaveBeenCalledWith({ phone: '+8801711000000' });
    expect(screen.getByText('We sent a 6-digit code to +8801711000000')).toBeInTheDocument();
  });

  it('asks for a number when the field is empty', async () => {
    await renderRoute('/login');
    await userEvent.click(await screen.findByRole('button', { name: 'Send code' }));
    expect(await screen.findByText('This field is required.')).toBeInTheDocument();
  });

  it('counts down the wait from Retry-After when rate limited', async () => {
    use(
      http.post(api('/portal/auth/otp/request'), () =>
        problem(429, 'OTP_RATE_LIMITED', {}, { 'Retry-After': '120' }),
      ),
    );
    await renderRoute('/login');
    await userEvent.type(await screen.findByLabelText('Phone number'), '+8801711000000');
    await userEvent.click(screen.getByRole('button', { name: 'Send code' }));
    const wait = await screen.findByRole('button', { name: /Try again in/ });
    expect(wait).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Too many tries');
  });

  it('says codes cannot be sent when the daily cap is reached', async () => {
    use(http.post(api('/portal/auth/otp/request'), () => problem(429, 'OTP_DAILY_CAP_REACHED')));
    await renderRoute('/login');
    await userEvent.type(await screen.findByLabelText('Phone number'), '+8801711000000');
    await userEvent.click(screen.getByRole('button', { name: 'Send code' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Please call your distributor');
  });

  it('shows a network failure in plain words', async () => {
    use(http.post(api('/portal/auth/otp/request'), () => HttpResponse.error()));
    await renderRoute('/login');
    await userEvent.type(await screen.findByLabelText('Phone number'), '+8801711000000');
    await userEvent.click(screen.getByRole('button', { name: 'Send code' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('says to ask the distributor when the shop is not registered', async () => {
    await renderRoute('/login');
    expect(
      await screen.findByText('Not registered yet? Ask your distributor to add you.'),
    ).toBeInTheDocument();
  });

  it('sends a signed-in visitor away from the login page', async () => {
    signIn();
    const view = await renderRoute('/login');
    await waitFor(() => expect(view.location().pathname).toBe('/'));
  });
});

describe('Login: code step', () => {
  beforeEach(async () => {
    authSession.reset();
    await authSession.restore();
  });

  it('goes back to the phone step when opened directly', async () => {
    const view = await renderRoute('/login/verify');
    await waitFor(() => expect(view.location().pathname).toBe('/login'));
  });

  it('checks the code has 6 digits before calling the API', async () => {
    const verify = vi.fn();
    use(
      requestOk(),
      http.post(api('/portal/auth/otp/verify'), () => {
        verify();
        return problem(400, 'OTP_INVALID');
      }),
    );
    await toVerify();
    await userEvent.type(screen.getByLabelText('6-digit code'), '123');
    await userEvent.click(screen.getByRole('button', { name: 'Verify and sign in' }));
    expect(
      await screen.findByText('Enter the 6-digit code from the text message.'),
    ).toBeInTheDocument();
    expect(verify).not.toHaveBeenCalled();
  });

  it('shows how many tries are left after a wrong code and clears the field', async () => {
    use(
      requestOk(),
      http.post(api('/portal/auth/otp/verify'), () =>
        problem(400, 'OTP_INVALID', { data: { attemptsRemaining: 2 } }),
      ),
    );
    await toVerify();
    await userEvent.type(screen.getByLabelText('6-digit code'), '111111');
    await userEvent.click(screen.getByRole('button', { name: 'Verify and sign in' }));
    expect(await screen.findByText('2 tries left before this code is locked.')).toBeInTheDocument();
    expect(screen.getByLabelText('6-digit code')).toHaveValue('');
  });

  it('accepts Bangla digits for the code', async () => {
    const verify = vi.fn();
    use(
      requestOk(),
      http.post(api('/portal/auth/otp/verify'), async ({ request }) => {
        verify(await request.json());
        return problem(400, 'OTP_INVALID');
      }),
    );
    await toVerify();
    await userEvent.type(screen.getByLabelText('6-digit code'), '১২৩৪৫৬');
    await userEvent.click(screen.getByRole('button', { name: 'Verify and sign in' }));
    await waitFor(() => expect(verify).toHaveBeenCalledOnce());
    expect(verify.mock.calls[0]?.[0]).toMatchObject({ code: '123456' });
  });

  it('tells the retailer an expired code needs a new one', async () => {
    use(
      requestOk(),
      http.post(api('/portal/auth/otp/verify'), () => problem(400, 'OTP_EXPIRED')),
    );
    await toVerify();
    await userEvent.type(screen.getByLabelText('6-digit code'), '111111');
    await userEvent.click(screen.getByRole('button', { name: 'Verify and sign in' }));
    expect(
      (await screen.findAllByText('This code has expired. Send a new one.')).length,
    ).toBeGreaterThan(0);
  });

  it('shows the resend countdown and keeps resend disabled until it ends', async () => {
    use(requestOk());
    await toVerify();
    expect(
      screen.getByRole('button', { name: /You can request a new code in \d+ s\./ }),
    ).toBeDisabled();
    expect(screen.getByText(/Code expires in/)).toBeInTheDocument();
  });

  it('allows resending when the server says it is time', async () => {
    const spy = vi.fn();
    let first = true;
    use(
      http.post(api('/portal/auth/otp/request'), async ({ request }) => {
        spy(await request.json());
        const body = first
          ? challenge({ resendAvailableAt: new Date(Date.now() - 1000).toISOString() })
          : challenge();
        first = false;
        return HttpResponse.json(body, { status: 202 });
      }),
    );
    await toVerify();
    await userEvent.click(screen.getByRole('button', { name: 'Send a new code' }));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
  });

  it('"Change number" returns to the phone step with the number filled in', async () => {
    use(requestOk());
    const view = await toVerify();
    await userEvent.click(screen.getByRole('button', { name: 'Change number' }));
    await waitFor(() => expect(view.location().pathname).toBe('/login'));
    expect(screen.getByLabelText('Phone number')).toHaveValue('+8801711000000');
  });

  it('goes to the page the retailer wanted after signing in (safe ?next only)', async () => {
    use(
      requestOk(),
      http.post(api('/portal/auth/otp/verify'), () =>
        json({
          accessToken: 'a',
          expiresIn: 600,
          user: { id: 'u', displayName: 'Rahman', userType: 'RETAILER', roles: ['RETAILER_USER'] },
        }),
      ),
      get('/portal/orders', { items: [], nextCursor: null }),
    );
    const view = await toVerify('/login?next=%2Forders');
    await userEvent.type(screen.getByLabelText('6-digit code'), '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Verify and sign in' }));
    await waitFor(() => expect(view.location().pathname).toBe('/orders'));
  });

  it('ignores an outside address in ?next', async () => {
    use(
      requestOk(),
      http.post(api('/portal/auth/otp/verify'), () =>
        json({
          accessToken: 'a',
          expiresIn: 600,
          user: { id: 'u', displayName: 'Rahman', userType: 'RETAILER', roles: ['RETAILER_USER'] },
        }),
      ),
    );
    const view = await toVerify('/login?next=%2F%2Fevil.example');
    await userEvent.type(screen.getByLabelText('6-digit code'), '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Verify and sign in' }));
    await waitFor(() => expect(view.location().pathname).toBe('/'));
  });
});

describe('Guarded routes', () => {
  beforeEach(async () => {
    authSession.reset();
    await authSession.restore();
  });

  it('keeps the wanted page in ?next when sending an anonymous visitor to login', async () => {
    await authSession.restore();
    const view = await renderRoute('/orders?status=DELIVERED');
    await waitFor(() => expect(view.location().pathname).toBe('/login'));
    expect(view.location().search).toBe('?next=%2Forders%3Fstatus%3DDELIVERED');
  });
});
