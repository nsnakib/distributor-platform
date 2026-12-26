import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '../../test/setup';
import { getMe, logoutAll } from '../generated/endpoints';
import { ApiError } from '../http/api-error';
import {
  api,
  clearCsrfCookie,
  meFixture,
  problem,
  sessionFixture,
  setCsrfCookie,
} from '../testing';
import { authSession } from './instance';
import { AuthSession, type AuthTransport } from './session';

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('authSession (in-memory token, refresh, CSRF)', () => {
  beforeEach(() => {
    authSession.reset();
    setCsrfCookie('csrf-1');
  });
  afterEach(() => {
    authSession.reset();
    clearCsrfCookie();
  });

  it('restores the session on page load with the refresh cookie and X-CSRF-Token', async () => {
    const seen: { csrf: string | null; credentials: RequestCredentials }[] = [];
    server.use(
      http.post(api('/auth/refresh'), ({ request }) => {
        seen.push({ csrf: request.headers.get('X-CSRF-Token'), credentials: request.credentials });
        return HttpResponse.json(sessionFixture({ accessToken: 'restored' }));
      }),
    );

    await expect(authSession.restore()).resolves.toBe(true);

    expect(seen).toEqual([{ csrf: 'csrf-1', credentials: 'same-origin' }]);
    expect(authSession.getSnapshot().status).toBe('authenticated');
    expect(authSession.peekAccessToken()).toBe('restored');
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it('is anonymous without calling the API when there is no CSRF cookie', async () => {
    clearCsrfCookie();
    const refresh = vi.fn();
    server.use(http.post(api('/auth/refresh'), refresh));

    await expect(authSession.restore()).resolves.toBe(false);

    expect(refresh).not.toHaveBeenCalled();
    expect(authSession.getSnapshot()).toMatchObject({ status: 'anonymous', reason: null });
  });

  it('shares one in-flight refresh between concurrent callers', async () => {
    let calls = 0;
    server.use(
      http.post(api('/auth/refresh'), async () => {
        calls += 1;
        await delay(20);
        return HttpResponse.json(sessionFixture({ accessToken: `token-${calls}` }));
      }),
    );

    const results = await Promise.all([
      authSession.refresh(),
      authSession.refresh(),
      authSession.refresh(),
    ]);

    expect(results).toEqual([true, true, true]);
    expect(calls).toBe(1);
    expect(authSession.peekAccessToken()).toBe('token-1');
  });

  it('refreshes once on 401 AUTH_TOKEN_EXPIRED and retries the request with the new token', async () => {
    authSession.setSession(sessionFixture({ accessToken: 'old' }));
    let refreshCalls = 0;
    const authHeaders: (string | null)[] = [];
    server.use(
      http.post(api('/auth/refresh'), async () => {
        refreshCalls += 1;
        await delay(10);
        return HttpResponse.json(sessionFixture({ accessToken: 'new' }));
      }),
      http.get(api('/me'), ({ request }) => {
        const auth = request.headers.get('Authorization');
        authHeaders.push(auth);
        return auth === 'Bearer new'
          ? HttpResponse.json(meFixture())
          : problem(401, 'AUTH_TOKEN_EXPIRED');
      }),
    );

    // Two parallel requests hit the expired token; only one refresh happens.
    const [first, second] = await Promise.all([getMe(), getMe()]);

    expect(first.data.displayName).toBe('Rahim Uddin');
    expect(second.status).toBe(200);
    expect(refreshCalls).toBe(1);
    expect(authHeaders.filter((h) => h === 'Bearer old')).toHaveLength(2);
    expect(authHeaders.filter((h) => h === 'Bearer new')).toHaveLength(2);
  });

  it('retries at most once and ends the session when the refresh is rejected', async () => {
    authSession.setSession(sessionFixture({ accessToken: 'old' }));
    let meCalls = 0;
    server.use(
      http.post(api('/auth/refresh'), () => problem(401, 'AUTH_REFRESH_REUSED')),
      http.get(api('/me'), () => {
        meCalls += 1;
        return problem(401, 'AUTH_TOKEN_EXPIRED');
      }),
    );

    const error = await getMe().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe('AUTH_TOKEN_EXPIRED');
    expect(meCalls).toBe(1);
    expect(authSession.getSnapshot()).toMatchObject({ status: 'anonymous', reason: 'expired' });
    expect(authSession.peekAccessToken()).toBeNull();
  });

  it('sends X-CSRF-Token on mutations but not on reads', async () => {
    authSession.setSession(sessionFixture());
    const csrf: Record<string, string | null> = {};
    server.use(
      http.get(api('/me'), ({ request }) => {
        csrf.get = request.headers.get('X-CSRF-Token');
        return HttpResponse.json(meFixture());
      }),
      http.post(api('/auth/logout-all'), ({ request }) => {
        csrf.post = request.headers.get('X-CSRF-Token');
        return new HttpResponse(null, { status: 204 });
      }),
    );

    await getMe();
    await logoutAll();

    expect(csrf).toEqual({ get: null, post: 'csrf-1' });
  });

  it('logout revokes the session with the CSRF header and clears the token even on failure', async () => {
    authSession.setSession(sessionFixture());
    let header: string | null = null;
    server.use(
      http.post(api('/auth/logout'), ({ request }) => {
        header = request.headers.get('X-CSRF-Token');
        return problem(500, 'INTERNAL_ERROR');
      }),
    );

    await authSession.logout();

    expect(header).toBe('csrf-1');
    expect(authSession.getSnapshot()).toMatchObject({ status: 'anonymous', reason: 'logout' });
  });

  it('ends the session when the API reports a revoked token', async () => {
    authSession.setSession(sessionFixture());
    server.use(http.get(api('/me'), () => problem(401, 'AUTH_TOKEN_INVALID')));

    await expect(getMe()).rejects.toMatchObject({ code: 'AUTH_TOKEN_INVALID' });
    expect(authSession.getSnapshot()).toMatchObject({ status: 'anonymous', reason: 'revoked' });
  });
});

describe('AuthSession timers and cross-tab coordination', () => {
  const transport = (
    accessToken = 'next',
  ): AuthTransport & { refresh: ReturnType<typeof vi.fn> } => ({
    refresh: vi.fn(() => Promise.resolve(sessionFixture({ accessToken }))),
    logout: vi.fn(() => Promise.resolve()),
    logoutAll: vi.fn(() => Promise.resolve()),
  });

  beforeEach(() => setCsrfCookie('csrf-1'));
  afterEach(() => {
    vi.useRealTimers();
    clearCsrfCookie();
  });

  it('refreshes proactively 60 seconds before the access token expires', async () => {
    vi.useFakeTimers();
    const session = new AuthSession({ channel: null, locks: null });
    const t = transport();
    session.configure(t);

    session.setSession(sessionFixture({ expiresIn: 600 }));
    await vi.advanceTimersByTimeAsync(539_000);
    expect(t.refresh).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1_000);
    expect(t.refresh).toHaveBeenCalledWith('csrf-1');
    expect(session.peekAccessToken()).toBe('next');
    session.dispose();
  });

  it('shares a refreshed token with other tabs and propagates sign-out', async () => {
    const name = `test-${Math.random()}`;
    const tabA = new AuthSession({ channelName: name, locks: null });
    const tabB = new AuthSession({ channelName: name, locks: null });
    const tB = transport();
    tabA.configure(transport());
    tabB.configure(tB);

    tabA.setSession(sessionFixture({ accessToken: 'from-a' }));
    await vi.waitFor(() => expect(tabB.peekAccessToken()).toBe('from-a'));
    expect(tabB.getSnapshot().status).toBe('authenticated');

    await tabA.logout();
    await vi.waitFor(() =>
      expect(tabB.getSnapshot()).toMatchObject({ status: 'anonymous', reason: 'remote-logout' }),
    );
    expect(tB.refresh).not.toHaveBeenCalled();
    tabA.dispose();
    tabB.dispose();
  });

  it('skips its own refresh when another tab refreshed while it waited for the lock', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const locks = {
      request: async <T>(_name: string, callback: () => Promise<T>) => {
        await gate;
        return callback();
      },
    };
    const name = `lock-${Math.random()}`;
    const tab = new AuthSession({ channelName: name, locks });
    const other = new AuthSession({ channelName: name, locks: null });
    const t = transport();
    tab.configure(t);
    other.configure(transport());

    const pending = tab.refresh();
    other.setSession(sessionFixture({ accessToken: 'other-tab' }));
    await vi.waitFor(() => expect(tab.peekAccessToken()).toBe('other-tab'));
    release();

    await expect(pending).resolves.toBe(true);
    expect(t.refresh).not.toHaveBeenCalled();
    tab.dispose();
    other.dispose();
  });
});
