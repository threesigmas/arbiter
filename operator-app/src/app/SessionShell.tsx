import { useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { AppShell } from '@/components/shell/AppShell';
import { StatusBar } from '@/components/shell/StatusBar';
import { Notice } from '@/components/ui/Notice';
import { Presence } from '@/components/ui/Presence';
import { CalloutModalHost } from '@/features/callouts/CalloutModalHost';
import { useRetryConnection } from '@/features/session/mutations';
import { isSessionReady, useAppInfo, useCallouts, useConnectionState, useVaultState } from '@/features/session/queries';
import {
  CONNECTION_ACTION_LABEL,
  connectionAction,
  connectionIndicator,
  retryText,
  useNow,
  vaultIndicator,
} from '@/features/session/status';

import { primaryNav } from './nav';

/**
 * The app shell for a session: navigation with the pending-request count on
 * Requests, the footer status bar (connection, vault, version), a reconnect
 * banner, and the request dialog host.
 */
export function SessionShell({ children }: { children: ReactNode }) {
  const connection = useConnectionState().data;
  const pending = useCallouts().data?.length ?? 0;
  const ready = isSessionReady(connection);

  return (
    <AppShell nav={primaryNav(pending)} statusBar={<SessionStatusBar />}>
      <div className="flex flex-col gap-5">
        <Presence show={!ready && connection !== undefined}>
          <ReconnectBanner />
        </Presence>
        {children}
      </div>
      <CalloutModalHost />
    </AppShell>
  );
}

function SessionStatusBar() {
  const navigate = useNavigate();
  const connection = useConnectionState().data;
  const vault = useVaultState().data;
  const version = useAppInfo().data?.app_version;
  const retry = useRetryConnection();
  const action = connectionAction(connection);

  const onConnection = () => {
    switch (action) {
      case 'retry':
        if (!retry.isPending) retry.mutate();
        break;
      case 'connect':
        void navigate({ to: '/connect' });
        break;
      case 'settings':
        void navigate({ to: '/about' });
        break;
    }
  };

  return (
    <StatusBar
      connection={connectionIndicator(connection)}
      vault={vault === undefined ? undefined : vaultIndicator(vault)}
      version={version}
      connectionAction={CONNECTION_ACTION_LABEL[action]}
      onConnection={onConnection}
    />
  );
}

function ReconnectBanner() {
  const connection = useConnectionState().data;
  const now = useNow();
  const retry = connection?.type === 'Error' ? connection.retry : null;
  return (
    <Notice tone="warning" title="Reconnecting… changes are paused.">
      {retry === null ? 'Arbiter is restoring the connection to the server.' : retryText(retry, now)}
    </Notice>
  );
}
