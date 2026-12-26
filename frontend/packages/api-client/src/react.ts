import { QueryClient } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { authSession } from './auth/instance';
import type { SessionSnapshot } from './auth/session';
import { ApiError } from './http/api-error';

/** Subscribe to the in-memory session (status, user, sign-out reason). */
export const useSession = (): SessionSnapshot =>
  useSyncExternalStore(authSession.subscribe, authSession.getSnapshot, authSession.getSnapshot);

const isClientError = (error: unknown): boolean =>
  error instanceof ApiError && error.status >= 400 && error.status < 500;

/** Query client defaults shared by both apps. */
export const createQueryClient = (): QueryClient =>
  new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        retry: (failureCount, error) => !isClientError(error) && failureCount < 2,
        refetchOnWindowFocus: true,
      },
      mutations: { retry: false },
    },
  });
