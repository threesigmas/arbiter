import { Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';

import { BootScreen } from '@/components/shell/BootScreen';
import { useBootState } from '@/features/session/boot';
import { describeError } from '@/features/session/errors';
import { useConnect, useRetryConnection } from '@/features/session/mutations';
import { useConnectionState, useIdentity, useServerInfo } from '@/features/session/queries';
import { retryText, useNow } from '@/features/session/status';

import { bootView } from './bootView';

/**
 * `/`: the splash. Starts connecting when the device is configured, maps the
 * connection state onto the BootScreen, and on a known target plays the
 * logo hand-off and routes on. Errors replace the mark (never an endless
 * pulse) with the reason and "Retry now".
 */
export function SplashPage() {
  const navigate = useNavigate();
  const identity = useIdentity();
  const server = useServerInfo();
  const connection = useConnectionState();
  const state = useBootState();
  const connect = useConnect();
  const retry = useRetryConnection();
  const now = useNow();

  const loadError = identity.error ?? server.error ?? connection.error ?? undefined;
  const view = bootView({ state, loadError });

  // Start connecting once when configured and idle.
  const startedRef = useRef(false);
  const { mutate: startConnect } = connect;
  useEffect(() => {
    if (view.shouldConnect && !startedRef.current) {
      startedRef.current = true;
      startConnect();
    }
  }, [view.shouldConnect, startConnect]);

  const reload = () => {
    void identity.refetch();
    void server.refetch();
    void connection.refetch();
  };

  let error = view.error;
  if (error === undefined && connect.error !== null) {
    error = { ...describeError(connect.error), kind: 'load', retry: null };
  }

  return (
    <>
      <BootScreen
        status={view.status}
        ready={view.ready}
        error={
          error === undefined
            ? undefined
            : {
                title: error.title,
                message: error.retry === null ? error.message : `${error.message} ${retryText(error.retry, now)}.`,
                retryLabel: 'Retry now',
                retrying: retry.isPending || connect.isPending,
                onRetry: () => {
                  if (error.kind === 'connection') retry.mutate();
                  else if (connect.error !== null) connect.mutate();
                  else reload();
                },
              }
        }
        // A fresh closure each render: BootScreen picks up the latest one
        // before it fires (also when reduced motion fires it at once).
        onRevealed={() => {
          if (view.target !== undefined) void navigate({ to: view.target, replace: true });
        }}
      />
      {error !== undefined && (
        <div className="fixed inset-x-0 bottom-0 flex justify-center gap-2 p-5">
          {error.kind === 'connection' && (
            <Link
              to="/connect"
              className="sg-pressable inline-flex min-h-touch items-center rounded-md px-3 text-sm text-text-secondary hover:bg-surface-hover hover:text-text focus-visible:focus-ring"
            >
              Connection details
            </Link>
          )}
          <Link
            to="/about"
            className="sg-pressable inline-flex min-h-touch items-center rounded-md px-3 text-sm text-text-secondary hover:bg-surface-hover hover:text-text focus-visible:focus-ring"
          >
            About
          </Link>
        </div>
      )}
    </>
  );
}
