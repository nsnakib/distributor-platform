import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { server } from '../../test/setup';
import { authSession } from '../auth/instance';
import { login } from '../generated/endpoints';
import { api, problem } from '../testing';
import { ApiError } from './api-error';
import { fieldErrorsFromProblem, pointerToFieldPath } from './problem';

describe('pointerToFieldPath', () => {
  it.each([
    ['/phone', 'phone'],
    ['/creditLimit/amountMinor', 'creditLimit.amountMinor'],
    ['/lines/0/quantity', 'lines.0.quantity'],
    ['/a~1b/c~0d', 'a/b.c~d'],
    ['#/email', 'email'],
    ['', null],
    ['phone', null],
  ])('%s → %s', (pointer, expected) => {
    expect(pointerToFieldPath(pointer)).toBe(expected);
  });
});

describe('fieldErrorsFromProblem', () => {
  it('maps errors[] pointers and parameters to fields', () => {
    const mapped = fieldErrorsFromProblem({
      type: 'about:blank',
      title: 'The request is not valid',
      status: 400,
      code: 'VALIDATION_FAILED',
      requestId: 'r1',
      errors: [
        { pointer: '/phone', code: 'PHONE_INVALID', detail: 'Use international format.' },
        { pointer: '/creditLimit/amountMinor', code: 'MIN_VALUE' },
        { parameter: 'limit', code: 'MAX_VALUE' },
        { code: 'REQUIRED' },
      ],
    });
    expect(mapped).toEqual([
      { field: 'phone', code: 'PHONE_INVALID', detail: 'Use international format.' },
      { field: 'creditLimit.amountMinor', code: 'MIN_VALUE' },
      { field: 'limit', code: 'MAX_VALUE' },
    ]);
  });

  it('maps CONFLICT_DUPLICATE to the field named in data.field', () => {
    expect(
      fieldErrorsFromProblem({
        type: 'about:blank',
        title: 'Duplicate',
        status: 409,
        code: 'CONFLICT_DUPLICATE',
        requestId: 'r2',
        data: { field: 'email' },
      }),
    ).toEqual([{ field: 'email', code: 'CONFLICT_DUPLICATE', data: { field: 'email' } }]);
  });
});

describe('apiFetch errors', () => {
  beforeEach(() => authSession.reset());

  it('throws ApiError with the parsed Problem Details and Retry-After', async () => {
    server.use(
      http.post(api('/auth/login'), () =>
        problem(423, 'AUTH_ACCOUNT_LOCKED', { detail: 'Locked' }, { 'Retry-After': '120' }),
      ),
    );
    const error = await login({ email: 'a@b.co', password: 'x' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    const apiError = error as ApiError;
    expect(apiError.status).toBe(423);
    expect(apiError.code).toBe('AUTH_ACCOUNT_LOCKED');
    expect(apiError.retryAfterSeconds).toBe(120);
    expect(apiError.requestId).toBe('req-test');
  });

  it('does not send a bearer token to anonymous operations', async () => {
    authSession.setSession({
      accessToken: 'secret',
      expiresIn: 600,
      user: { id: 'u', displayName: 'U', userType: 'STAFF', roles: [] },
    });
    let authorization: string | null = 'unset';
    server.use(
      http.post(api('/auth/login'), ({ request }) => {
        authorization = request.headers.get('Authorization');
        return HttpResponse.json({ accessToken: 't', expiresIn: 600, user: {} });
      }),
    );
    await login({ email: 'a@b.co', password: 'x' });
    expect(authorization).toBeNull();
    authSession.reset();
  });

  it('reports network failures as NETWORK_ERROR', async () => {
    server.use(http.post(api('/auth/login'), () => HttpResponse.error()));
    await expect(login({ email: 'a@b.co', password: 'x' })).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
    });
  });
});
