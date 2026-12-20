import { QueryClient } from '@tanstack/react-query';

import { log } from './log';

const queryLog = log.child('query');

/**
 * One QueryClient per app. Tuned for a desktop client talking to a local
 * daemon over IPC: no refetch on window focus, short retries, errors logged
 * by query key only (never by payload).
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        gcTime: 5 * 60_000,
        retry: (failureCount) => failureCount < 2,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
      mutations: {
        retry: false,
        onError: (error) => {
          queryLog.warn('mutation failed', { error: error.name });
        },
      },
    },
  });
}
