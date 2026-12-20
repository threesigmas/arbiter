import { useMutation, useQueryClient } from '@tanstack/react-query';

import { commands } from '@/bindings';
import { queryKeys, unwrap } from '@/lib/ipc';

import { applyConnectionState } from './events';

/**
 * Connection commands. Each returns the new `ConnectionState`, which is
 * written to the cache at once (events follow with the progress).
 */

export function useConnect() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(commands.connectionConnect()),
    onSuccess: (state) => {
      applyConnectionState(queryClient, state);
    },
  });
}

export function useRetryConnection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(commands.connectionRetry()),
    onSuccess: (state) => {
      applyConnectionState(queryClient, state);
    },
  });
}

export function useDisconnect() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(commands.connectionDisconnect()),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.connection });
    },
  });
}

/** Disconnects and deletes the server and token; the identity stays. */
export function useForgetServer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(commands.serverForget()),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.server }),
        queryClient.invalidateQueries({ queryKey: queryKeys.connection }),
      ]);
    },
  });
}
