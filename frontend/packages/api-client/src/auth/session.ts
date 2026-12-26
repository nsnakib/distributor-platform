import type { Session, SessionUser } from '../generated/model';
import { ApiError } from '../http/api-error';
import { getCsrfToken } from '../http/cookies';

/**
 * Client-side session (FE-1.02, API design 3.7, ADR 0013).
 *
 * - The access token lives in this object only: never in localStorage, sessionStorage or cookies.
 * - Refresh uses the HttpOnly `__Host-rt` cookie plus `X-CSRF-Token` (double submit).
 * - One refresh at a time per tab (`inflight`), serialised across tabs with the Web Locks API when
 *   available; the tab that refreshed shares the result over a BroadcastChannel so the other tabs
 *   adopt it instead of rotating the refresh token again.
 * - Proactive refresh `refreshLeadMs` (60 s) before expiry; silent refresh on page load (`restore`).
 */

export type SessionStatus = 'restoring' | 'authenticated' | 'anonymous';
export type SignOutReason = 'logout' | 'expired' | 'remote-logout' | 'revoked';

export interface SessionSnapshot {
  status: SessionStatus;
  user: SessionUser | null;
  /** Why the session ended, when `status` is `anonymous` after having been authenticated. */
  reason: SignOutReason | null;
}

/** Network operations used by the session; wired to the generated client in `index.ts`. */
export interface AuthTransport {
  refresh: (csrfToken: string) => Promise<Session>;
  logout: (csrfToken: string) => Promise<void>;
  logoutAll: () => Promise<void>;
}

type ChannelMessage =
  | { type: 'session'; accessToken: string; expiresAt: number; user: SessionUser }
  | { type: 'signed-out'; reason: SignOutReason };

interface LockManagerLike {
  request<T>(name: string, callback: () => Promise<T>): Promise<T>;
}

export interface AuthSessionOptions {
  channelName?: string;
  lockName?: string;
  refreshLeadMs?: number;
  now?: () => number;
  /** Override for tests; defaults to `navigator.locks` when present. */
  locks?: LockManagerLike | null;
  /** Override for tests; defaults to a real BroadcastChannel when present. */
  channel?: BroadcastChannel | null;
}

const REFRESH_LEAD_MS = 60_000;
/** Below this, the token is treated as expired and a request waits for a refresh first. */
const MIN_VALIDITY_MS = 5_000;

const defaultLocks = (): LockManagerLike | null => {
  if (typeof navigator === 'undefined') return null;
  const locks = (navigator as Navigator & { locks?: LockManagerLike }).locks;
  return locks && typeof locks.request === 'function' ? locks : null;
};

const defaultChannel = (name: string): BroadcastChannel | null => {
  if (typeof BroadcastChannel === 'undefined') return null;
  const channel = new BroadcastChannel(name);
  // Node (tests/SSR) keeps the process alive for an open channel; browsers have no unref.
  (channel as BroadcastChannel & { unref?: () => void }).unref?.();
  return channel;
};

export class AuthSession {
  private accessToken: string | null = null;
  private expiresAt = 0;
  private snapshot: SessionSnapshot = { status: 'restoring', user: null, reason: null };
  private inflight: Promise<boolean> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private transport: AuthTransport | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly channel: BroadcastChannel | null;
  private readonly locks: LockManagerLike | null;
  private readonly lockName: string;
  private readonly refreshLeadMs: number;
  private readonly now: () => number;

  constructor(options: AuthSessionOptions = {}) {
    this.refreshLeadMs = options.refreshLeadMs ?? REFRESH_LEAD_MS;
    this.now = options.now ?? (() => Date.now());
    this.lockName = options.lockName ?? 'dp-auth-refresh';
    this.locks = options.locks === undefined ? defaultLocks() : options.locks;
    this.channel =
      options.channel === undefined
        ? defaultChannel(options.channelName ?? 'dp-auth')
        : options.channel;
    this.channel?.addEventListener('message', (event: MessageEvent<ChannelMessage>) => {
      this.onChannelMessage(event.data);
    });
  }

  configure(transport: AuthTransport): void {
    this.transport = transport;
  }

  // ---- state ---------------------------------------------------------------------------------

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): SessionSnapshot => this.snapshot;

  /** Current token without waiting (for diagnostics/tests). */
  peekAccessToken(): string | null {
    return this.accessToken;
  }

  /** Called with the `Session` body returned by login, OTP verify, invitation accept or refresh. */
  setSession(session: Session): void {
    this.apply(session.accessToken, this.now() + session.expiresIn * 1000, session.user);
    this.post({
      type: 'session',
      accessToken: session.accessToken,
      expiresAt: this.expiresAt,
      user: session.user,
    });
  }

  /**
   * Token for an outgoing request. Waits for an in-flight refresh, and refreshes first when the
   * token is missing validity (e.g. the tab slept through the proactive timer).
   */
  async getAccessToken(): Promise<string | null> {
    if (this.inflight) await this.inflight;
    if (this.accessToken && this.expiresAt - this.now() < MIN_VALIDITY_MS) {
      await this.refresh();
    }
    return this.accessToken;
  }

  // ---- refresh -------------------------------------------------------------------------------

  /** Silent refresh on page load to restore the session from the refresh cookie. */
  async restore(): Promise<boolean> {
    if (this.snapshot.status === 'authenticated' && this.isFresh()) return true;
    const ok = await this.refresh();
    if (!ok && this.snapshot.status === 'restoring') this.setAnonymous(null);
    return ok;
  }

  /** Single in-flight refresh: concurrent callers share one network call. */
  refresh(): Promise<boolean> {
    this.inflight ??= this.refreshExclusive().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async refreshExclusive(): Promise<boolean> {
    const tokenBefore = this.accessToken;
    const run = () => this.performRefresh(tokenBefore);
    return this.locks ? this.locks.request(this.lockName, run) : run();
  }

  private async performRefresh(tokenBefore: string | null): Promise<boolean> {
    // Another tab refreshed while this one waited for the lock, and shared the new token.
    if (this.accessToken && this.accessToken !== tokenBefore && this.isFresh()) return true;
    if (!this.transport) throw new Error('AuthSession transport is not configured');
    const csrf = getCsrfToken();
    if (!csrf) {
      // No CSRF cookie means no refresh cookie either: there is no session to restore.
      this.endSession('expired');
      return false;
    }
    try {
      const session = await this.transport.refresh(csrf);
      this.setSession(session);
      return true;
    } catch (error) {
      if (error instanceof ApiError && !error.isNetworkError && error.status < 500) {
        // AUTH_REFRESH_INVALID, AUTH_REFRESH_REUSED, TENANT_MISMATCH, CSRF_TOKEN_INVALID, ...
        this.endSession('expired');
        return false;
      }
      // Network or server failure: keep the current state; callers surface the error.
      return false;
    }
  }

  // ---- sign out ------------------------------------------------------------------------------

  /** Revoke this session (cookie + CSRF) and clear local state, even if the network call fails. */
  async logout(): Promise<void> {
    const csrf = getCsrfToken();
    try {
      if (csrf && this.transport) await this.transport.logout(csrf);
    } catch {
      // The local session ends regardless; the refresh token expires server-side.
    } finally {
      this.endSession('logout');
    }
  }

  /** Revoke every session of the user (bearer-authenticated), then clear local state. */
  async logoutAll(): Promise<void> {
    if (!this.transport) throw new Error('AuthSession transport is not configured');
    await this.transport.logoutAll();
    this.endSession('logout');
  }

  /** The API rejected the access token for good (revoked session, wrong tenant). */
  invalidate(): void {
    if (this.snapshot.status !== 'anonymous') this.endSession('revoked');
  }

  // ---- internals -----------------------------------------------------------------------------

  private isFresh(): boolean {
    return this.accessToken !== null && this.expiresAt - this.now() > this.refreshLeadMs;
  }

  private apply(accessToken: string, expiresAt: number, user: SessionUser): void {
    this.accessToken = accessToken;
    this.expiresAt = expiresAt;
    this.schedule();
    this.emit({ status: 'authenticated', user, reason: null });
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    const delay = Math.max(0, this.expiresAt - this.refreshLeadMs - this.now());
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.refresh();
    }, delay);
  }

  private endSession(reason: SignOutReason, broadcast = true): void {
    const wasSignedIn = this.snapshot.status === 'authenticated';
    this.accessToken = null;
    this.expiresAt = 0;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.setAnonymous(wasSignedIn ? reason : null);
    if (broadcast && wasSignedIn) this.post({ type: 'signed-out', reason });
  }

  private setAnonymous(reason: SignOutReason | null): void {
    this.emit({ status: 'anonymous', user: null, reason });
  }

  private emit(next: SessionSnapshot): void {
    this.snapshot = next;
    for (const listener of this.listeners) listener();
  }

  private post(message: ChannelMessage): void {
    try {
      this.channel?.postMessage(message);
    } catch {
      // A closed channel must never break authentication.
    }
  }

  private onChannelMessage(message: ChannelMessage): void {
    if (message.type === 'session') {
      if (message.expiresAt > this.expiresAt) {
        this.apply(message.accessToken, message.expiresAt, message.user);
      }
    } else if (this.snapshot.status === 'authenticated') {
      this.endSession(message.reason === 'logout' ? 'remote-logout' : message.reason, false);
    }
  }

  /** Forget all state (tests, or a hard reset after a tenant switch). */
  reset(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.inflight = null;
    this.accessToken = null;
    this.expiresAt = 0;
    this.emit({ status: 'restoring', user: null, reason: null });
  }

  /** Test helper: stop timers and close the channel. */
  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.channel?.close();
    this.listeners.clear();
  }
}
