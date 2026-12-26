import { ApiError } from '@distributor/api-client';
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { isUncertainOutcome, useFormIdempotencyKey } from './idempotency-key';

const refusal = (status: number, code: string) =>
  new ApiError(status, { type: 'about:blank', title: code, status, code, requestId: 'r' }, null);

describe('isUncertainOutcome', () => {
  it('is true when the request may have reached the server', () => {
    expect(isUncertainOutcome(ApiError.network(new Error('offline')))).toBe(true);
    expect(isUncertainOutcome(refusal(503, 'SERVICE_UNAVAILABLE'))).toBe(true);
    expect(isUncertainOutcome(refusal(429, 'RATE_LIMITED'))).toBe(true);
    expect(isUncertainOutcome(refusal(409, 'IDEMPOTENCY_REQUEST_IN_PROGRESS'))).toBe(true);
  });

  it('is false for a definite answer', () => {
    expect(isUncertainOutcome(refusal(422, 'STOCK_INSUFFICIENT'))).toBe(false);
    expect(isUncertainOutcome(refusal(403, 'PERMISSION_DENIED'))).toBe(false);
    expect(isUncertainOutcome(new Error('bug'))).toBe(false);
  });
});

describe('useFormIdempotencyKey', () => {
  it('reuses the key for the same body after an uncertain failure', () => {
    const { result } = renderHook(() => useFormIdempotencyKey());
    const first = result.current.keyFor('{"a":1}');
    result.current.settle(refusal(503, 'SERVICE_UNAVAILABLE'));
    expect(result.current.keyFor('{"a":1}')).toBe(first);
  });

  it('uses a new key once the person changed the request', () => {
    const { result } = renderHook(() => useFormIdempotencyKey());
    const first = result.current.keyFor('{"a":1}');
    result.current.settle(ApiError.network(new Error('offline')));
    expect(result.current.keyFor('{"a":2}')).not.toBe(first);
  });

  it('uses a new key after a success, a refusal or a reset', () => {
    const { result } = renderHook(() => useFormIdempotencyKey());
    const first = result.current.keyFor('x');
    result.current.settle();
    const second = result.current.keyFor('x');
    expect(second).not.toBe(first);
    result.current.settle(refusal(422, 'STOCK_INSUFFICIENT'));
    const third = result.current.keyFor('x');
    expect(third).not.toBe(second);
    result.current.reset();
    expect(result.current.keyFor('x')).not.toBe(third);
  });
});
