import { Link } from '@tanstack/react-router';
import { Plug, RotateCw, Unplug } from 'lucide-react';

import { PageFrame } from '@/app/PageFrame';
import type { ConnectionState_Serialize, ServerEndpoint } from '@/bindings';
import { Fingerprint } from '@/components/data/Hash';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EchoLoader } from '@/components/ui/EchoLoader';
import { Notice } from '@/components/ui/Notice';
import { Presence } from '@/components/ui/Presence';
import { StateSwap } from '@/components/ui/StateSwap';
import { allow, useBootGuard } from '@/features/session/boot';
import { describeConnectionError, describeError, endpointLabel, type ErrorCopy } from '@/features/session/errors';
import { useConnect, useDisconnect, useRetryConnection } from '@/features/session/mutations';
import { useConnectionState, useServerInfo } from '@/features/session/queries';
import { retryText, useNow } from '@/features/session/status';

import { ForgetServerButton } from './ForgetServerButton';

/** What the connect screen shows for each connection state. */
export type ConnectView =
  | { kind: 'progress'; line: string; server: ServerEndpoint }
  | { kind: 'idle' }
  | { kind: 'error'; copy: ErrorCopy; server: ServerEndpoint | null; state: Extract<ConnectionState_Serialize, { type: 'Error' }> }
  | { kind: 'elsewhere' };

export function connectView(state: ConnectionState_Serialize): ConnectView {
  switch (state.type) {
    case 'Connecting':
      return {
        kind: 'progress',
        line:
          state.attempt > 1
            ? `Connecting to ${endpointLabel(state.server)} · attempt ${String(state.attempt)}`
            : `Connecting to ${endpointLabel(state.server)}`,
        server: state.server,
      };
    case 'Authenticating':
      return {
        kind: 'progress',
        line: state.with_bootstrap_token ? 'Registering this device with the server' : 'Signing in with your operator key',
        server: state.server,
      };
    case 'Disconnected':
      return { kind: 'idle' };
    case 'Error':
      return { kind: 'error', copy: describeConnectionError(state.error, state.server), server: state.server, state };
    case 'Connected':
    case 'NotConfigured':
      // The guard moves on from here.
      return { kind: 'elsewhere' };
  }
}

const linkClass =
  'sg-pressable inline-flex min-h-touch items-center rounded-md px-3 text-sm text-text-secondary hover:bg-surface-hover hover:text-text focus-visible:focus-ring';

/** `/connect`: connecting / authenticating / error + retry / disconnected. */
export function ConnectPage() {
  useBootGuard(allow.connect);
  const connection = useConnectionState().data;
  const server = useServerInfo().data;
  const connect = useConnect();
  const retry = useRetryConnection();
  const disconnect = useDisconnect();
  const now = useNow();

  const view = connection === undefined ? undefined : connectView(connection);
  const endpoint =
    view?.kind === 'progress' ? view.server : view?.kind === 'error' ? (view.server ?? server?.endpoint) : server?.endpoint;
  const actionError = connect.error ?? retry.error ?? disconnect.error;
  const actionCopy = actionError === null ? undefined : describeError(actionError);

  const stateKey = view === undefined || view.kind === 'elsewhere' ? 'loading' : view.kind;

  return (
    <PageFrame center>
      {/* Each connection state replaces the last with the kit's in-pane state change. */}
      <StateSwap stateKey={stateKey} enter={stateKey === 'loading' ? null : 'sg-state-in'}>
      {view === undefined || view.kind === 'elsewhere' ? (
        <EchoLoader label="Loading" className="sg-loader-in" />
      ) : view.kind === 'progress' ? (
        <div className="flex flex-col items-center gap-5 text-center">
          <EchoLoader size={64} label={view.line} status={view.line} />
          <Button
            variant="secondary"
            icon={<Unplug aria-hidden />}
            loading={disconnect.isPending}
            onClick={() => {
              disconnect.mutate();
            }}
          >
            Cancel
          </Button>
        </div>
      ) : view.kind === 'idle' ? (
        <div className="flex flex-col gap-4">
          <h1 className="m-0 text-2xl font-semibold">Not connected</h1>
          <p className="m-0 text-sm text-text-secondary">Arbiter is not connected to the server.</p>
          <div>
            <Button
              variant="primary"
              size="lg"
              icon={<Plug aria-hidden />}
              loading={connect.isPending}
              onClick={() => {
                connect.mutate();
              }}
            >
              Connect
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <h1 className="sr-only">Connection failed</h1>
          <Notice tone="negative" title={view.copy.title}>
            <span className="block">{view.copy.message}</span>
            {view.copy.detail !== undefined && (
              <span className="data mt-2 block text-xs break-words text-text-muted">{view.copy.detail}</span>
            )}
          </Notice>
          {view.state.retry !== null && (
            <p className="data m-0 text-sm text-text-secondary" role="status">
              {retryText(view.state.retry, now)}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              icon={<RotateCw aria-hidden />}
              loading={retry.isPending}
              onClick={() => {
                retry.mutate();
              }}
            >
              Retry now
            </Button>
            <Button asChild variant="secondary">
              <Link to="/onboarding/server">Change server</Link>
            </Button>
          </div>
        </div>
      )}
      </StateSwap>

      <Presence show={actionCopy !== undefined}>
        {actionCopy !== undefined && (
          <Notice tone="negative" title={actionCopy.title}>
            {actionCopy.message}
          </Notice>
        )}
      </Presence>

      {endpoint !== undefined && (
        <Card className="flex flex-col gap-3">
          <dl className="m-0 flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <dt className="text-xs text-text-muted">Server</dt>
              <dd className="data m-0">{endpointLabel(endpoint)}</dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-xs text-text-muted">Certificate fingerprint</dt>
              <dd className="m-0">
                <Fingerprint value={endpoint.ca_fingerprint} />
              </dd>
            </div>
          </dl>
        </Card>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <ForgetServerButton />
        <Link to="/about" className={linkClass}>
          Settings
        </Link>
      </div>
    </PageFrame>
  );
}
