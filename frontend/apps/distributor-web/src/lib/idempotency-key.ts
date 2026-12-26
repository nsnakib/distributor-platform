import { isApiError } from '@distributor/api-client';
import { useCallback, useRef } from 'react';

/**
 * True when the request may or may not have reached the server, so a retry must carry the same
 * Idempotency-Key: a network failure, a 5xx, 429, or "the first request is still running".
 */
export const isUncertainOutcome = (error: unknown): boolean =>
  isApiError(error) &&
  (error.status === 0 ||
    error.status >= 500 ||
    error.status === 429 ||
    error.code === 'IDEMPOTENCY_REQUEST_IN_PROGRESS');

/**
 * One Idempotency-Key per form instance (API design 5.5). The same key is sent again while the
 * outcome of the last attempt is unknown and the request body is unchanged, so a retry can never
 * post twice. Once the server gave a definite answer (success or a refusal), or the person changed
 * what is sent, the next attempt gets a new key: a corrected request is not a replay of a refused
 * one.
 */
export const useFormIdempotencyKey = () => {
  const current = useRef<{ key: string; fingerprint: string } | null>(null);
  /** Key for a request with this body (`fingerprint`, e.g. its JSON). */
  const keyFor = useCallback((fingerprint: string): string => {
    if (current.current?.fingerprint !== fingerprint) {
      current.current = { key: crypto.randomUUID(), fingerprint };
    }
    return current.current.key;
  }, []);
  /** Call when an attempt ended; leave `error` out after a success. */
  const settle = useCallback((error?: unknown) => {
    if (error === undefined || !isUncertainOutcome(error)) current.current = null;
  }, []);
  /** Forget the key, e.g. when the form is reset for a new document. */
  const reset = useCallback(() => {
    current.current = null;
  }, []);
  return { keyFor, settle, reset };
};
