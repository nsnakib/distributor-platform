/** Test helpers for MSW-based tests in every package. Never import from application code. */
import { HttpResponse } from 'msw';
import type { Me, PortalMe, ProblemDetails, Session, SessionUser } from './generated/model';
import { CSRF_COOKIE } from './http/cookies';

export const api = (path: string): string => `*/api/v1${path}`;

export const problem = (
  status: number,
  code: string,
  extra: Partial<ProblemDetails> = {},
  headers: Record<string, string> = {},
) =>
  HttpResponse.json(
    { type: 'about:blank', title: code, status, code, requestId: 'req-test', ...extra },
    { status, headers: { 'Content-Type': 'application/problem+json', ...headers } },
  );

export const sessionUser = (overrides: Partial<SessionUser> = {}): SessionUser => ({
  id: '0193e0a2-7c41-7d1e-9f5a-1b2c3d4e5f60',
  displayName: 'Rahim Uddin',
  userType: 'STAFF',
  roles: ['OWNER'],
  ...overrides,
});

export const sessionFixture = (overrides: Partial<Session> = {}): Session => ({
  accessToken: 'access-1',
  expiresIn: 600,
  user: sessionUser(),
  ...overrides,
});

export const meFixture = (overrides: Partial<Me> = {}): Me => ({
  id: '0193e0a2-7c41-7d1e-9f5a-1b2c3d4e5f60',
  displayName: 'Rahim Uddin',
  email: 'rahim@example.com',
  userType: 'STAFF',
  loginMethod: 'EMAIL_PASSWORD',
  language: 'en',
  roles: ['OWNER'],
  permissions: ['users.read', 'users.manage'],
  tenant: {
    id: '0193e0a1-0000-7000-8000-000000000001',
    slug: 'demo',
    name: 'Demo Distribution',
    countryCode: 'BD',
    timeZone: 'Asia/Dhaka',
    currency: 'BDT',
    locale: 'en',
  },
  version: 1,
  ...overrides,
});

export const portalMeFixture = (overrides: Partial<PortalMe> = {}): PortalMe => ({
  user: sessionUser({
    displayName: 'Rahman Store',
    userType: 'RETAILER',
    roles: ['RETAILER_USER'],
  }),
  retailer: {
    id: '0193e0a3-0000-7000-8000-000000000010',
    code: 'R-0001',
    name: 'Rahman General Store',
    status: 'ACTIVE',
  },
  distributor: {
    name: 'Demo Distribution',
    slug: 'demo',
    countryCode: 'BD',
    currency: 'BDT',
    timeZone: 'Asia/Dhaka',
  },
  ...overrides,
});

export const setCsrfCookie = (value = 'csrf-test'): void => {
  document.cookie = `${CSRF_COOKIE}=${value}; Path=/; Secure; SameSite=Strict`;
};

export const clearCsrfCookie = (): void => {
  document.cookie = `${CSRF_COOKIE}=; Path=/; Secure; Max-Age=0`;
};
