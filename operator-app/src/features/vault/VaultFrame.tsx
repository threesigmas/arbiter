import type { ReactNode } from 'react';

import { PageFrame } from '@/app/PageFrame';
import { StatusPill } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { Notice } from '@/components/ui/Notice';
import { Presence } from '@/components/ui/Presence';
import { StateSwap } from '@/components/ui/StateSwap';
import type { ErrorCopy } from '@/features/session/errors';
import { isTransientConnection, useConnectionState, vaultFromConnection } from '@/features/session/queries';
import { retryText, useNow, vaultStatus } from '@/features/session/status';

/** Card frame shared by the vault screens: vault status pill, title, text, body. */
export function VaultFrame({ title, intro, children }: { title: string; intro: ReactNode; children: ReactNode }) {
  const connection = useConnectionState().data;
  const vault = vaultFromConnection(connection);
  const view = vault === undefined ? undefined : vaultStatus(vault);
  return (
    <PageFrame width="narrow" center>
      <Card className="flex flex-col gap-5">
        <div className="flex flex-col items-start gap-3">
          {view !== undefined && (
            <StateSwap stateKey={view.label} className="inline-flex">
              <StatusPill status={view.status} label={view.label} />
            </StateSwap>
          )}
          <h1 className="m-0 text-2xl font-semibold">{title}</h1>
          <p className="m-0 text-sm text-text-secondary">{intro}</p>
        </div>
        <Presence show={isTransientConnection(connection)}>
          <ReconnectNotice />
        </Presence>
        {children}
      </Card>
    </PageFrame>
  );
}

function ReconnectNotice() {
  const connection = useConnectionState().data;
  const now = useNow();
  const retry = connection?.type === 'Error' ? connection.retry : null;
  return (
    <Notice tone="warning" title="Reconnecting">
      {retry === null ? 'Waiting for the server.' : retryText(retry, now)}
    </Notice>
  );
}

export function ErrorNotice({ copy }: { copy: ErrorCopy }) {
  return (
    <Notice tone="negative" title={copy.title}>
      <span className="block">{copy.message}</span>
      {copy.detail !== undefined && <span className="data mt-1 block text-xs break-words text-text-muted">{copy.detail}</span>}
    </Notice>
  );
}
