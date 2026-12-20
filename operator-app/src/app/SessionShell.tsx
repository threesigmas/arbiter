import { useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { AppShell } from '@/components/shell/AppShell';
import { StatusPill } from '@/components/ui/Badge';
import { Notice } from '@/components/ui/Notice';
import { Presence } from '@/components/ui/Presence';
import { StateSwap } from '@/components/ui/StateSwap';
import { CalloutModalHost } from '@/features/callouts/CalloutModalHost';
import { isSessionReady, useCallouts, useConnectionState, useVaultState } from '@/features/session/queries';
import { connectionStatus, retryText, useNow, vaultStatus } from '@/features/session/status';

import { primaryNav } from './nav';

/**
 * The app shell for a session: navigation with the pending-callout count,
 * connection + vault status pills, the callout indicator, a reconnect banner,
 * and the callout modal host.
 */
export function SessionShell({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const connection = useConnectionState().data;
  const vault = useVaultState().data;
  const pending = useCallouts().data?.length ?? 0;
  const ready = isSessionReady(connection);

  const conn = connectionStatus(connection);
  const vaultView = vault === undefined ? undefined : vaultStatus(vault);

  return (
    <AppShell
      nav={primaryNav(pending)}
      status={
        <>
          {/* Each pill cross-fades to its new state (the kit's in-pane state change). */}
          <StateSwap stateKey={conn.label} className="inline-flex">
            <StatusPill status={conn.status} label={conn.label} />
          </StateSwap>
          {vaultView !== undefined && (
            <StateSwap stateKey={vaultView.label} className="inline-flex">
              <StatusPill status={vaultView.status} label={`Vault ${vaultView.label.toLowerCase()}`} />
            </StateSwap>
          )}
        </>
      }
      statusCompact={
        <StateSwap stateKey={ready ? 'Connected' : conn.label} className="inline-flex min-w-0">
          <StatusPill status={conn.status} label={ready ? 'Connected' : conn.label} />
        </StateSwap>
      }
      callout={{
        count: pending,
        label: 'Pending requests',
        onClick: () => {
          void navigate({ to: '/callouts' });
        },
      }}
    >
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
