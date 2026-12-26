import { isApiError } from '@distributor/api-client';
import { useCallback, useRef } from 'react';

/**
 * True when the request may or may not have reached the server, so a retry must carry the same
 * Idempotency-Key (network failure, 5xx, 429, or "the first request is still running").
 */
export const isUncertain = (error: unknown): boolean =>
  isApiError(error) &&
  (error.status === 0 ||
    error.status >= 500 ||
    error.status === 429 ||
    error.code === 'IDEMPOTENCY_REQUEST_IN_PROGRESS');

/**
 * One Idempotency-Key per logical action (submit this order). The same key is reused while the
 * outcome is uncertain, and replaced once the server gave a definite answer (success or a
 * refusal), so a deliberate second attempt is never mistaken for a replay.
 */
export const useAttemptKey = () => {
  const key = useRef<string | null>(null);
  const get = useCallback(() => {
    key.current ??= crypto.randomUUID();
    return key.current;
  }, []);
  /** Call when the attempt ended; `error` undefined means success. */
  const settle = useCallback((error?: unknown) => {
    if (error === undefined || !isUncertain(error)) key.current = null;
  }, []);
  return { get, settle };
};
