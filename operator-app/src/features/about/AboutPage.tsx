import { Link } from '@tanstack/react-router';
import { ArrowLeft, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';

import { PageFrame } from '@/app/PageFrame';
import { SessionShell } from '@/app/SessionShell';
import { Fingerprint } from '@/components/data/Hash';
import { Logo } from '@/components/brand/Logo';
import { Badge } from '@/components/ui/Badge';
import { Panel } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { ForgetServerButton } from '@/features/connection/ForgetServerButton';
import { describeError, endpointLabel, keyStoreLabel, platformLabel } from '@/features/session/errors';
import { useAppInfo, useIdentity, useServerInfo, useSessionReady } from '@/features/session/queries';

/** `/about`: inside the app shell when the session is ready, standalone otherwise. */
export function AboutPage() {
  const ready = useSessionReady();
  if (ready) {
    return (
      <SessionShell>
        <AboutContent />
      </SessionShell>
    );
  }
  return (
    <PageFrame width="wide">
      <div>
        <Link
          to="/"
          className="sg-pressable inline-flex min-h-touch items-center gap-2 rounded-md px-3 text-sm text-text-secondary hover:bg-surface-hover hover:text-text focus-visible:focus-ring"
        >
          <ArrowLeft aria-hidden className="size-4" />
          Back
        </Link>
      </div>
      <AboutContent />
    </PageFrame>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 border-b border-border py-3 last:border-b-0 sm:grid-cols-[200px_minmax(0,1fr)] sm:gap-4">
      <dt className="text-sm text-text-muted">{label}</dt>
      <dd className="m-0 min-w-0 text-sm break-words text-text">{children}</dd>
    </div>
  );
}

function Pending({ error }: { error: Error | null }) {
  return error === null ? (
    <Skeleton text className="w-1/2" />
  ) : (
    <span className="text-text-muted">{describeError(error).title}</span>
  );
}

function AboutContent() {
  const app = useAppInfo();
  const server = useServerInfo();
  const identity = useIdentity();

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col items-start gap-3">
        <Logo variant="lockup" width={176} clearSpace={false} />
        <h1 className="m-0 text-2xl font-semibold">About Arbiter</h1>
      </div>

      <Panel title="App">
        <dl className="m-0">
          {app.data === undefined ? (
            <Row label="Version">
              <Pending error={app.error} />
            </Row>
          ) : (
            <>
              <Row label="Version">
                <span className="data">{app.data.app_version}</span>
              </Row>
              <Row label="Commit">
                <span className="data">{app.data.git_commit}</span>
              </Row>
              <Row label="Tauri">
                <span className="data">{app.data.tauri_version}</span>
              </Row>
              <Row label="Identifier">
                <span className="data">{app.data.identifier}</span>
              </Row>
              <Row label="Platform">{platformLabel(app.data.platform)}</Row>
              <Row label="Key store">
                <span className="inline-flex flex-wrap items-center gap-2">
                  {keyStoreLabel(app.data.keystore)}
                  {app.data.keystore === 'DevFile' && (
                    <Badge tone="warning" icon={<TriangleAlert aria-hidden />}>
                      Dev key store
                    </Badge>
                  )}
                </span>
              </Row>
              <Row label="Protocol revision">
                <span className="data">{app.data.proto_revision}</span>
              </Row>
            </>
          )}
        </dl>
      </Panel>

      <Panel title="Server" actions={server.data === null || server.data === undefined ? undefined : <ForgetServerButton />}>
        <dl className="m-0">
          {server.data === undefined ? (
            <Row label="Server">
              <Pending error={server.error} />
            </Row>
          ) : server.data === null ? (
            <Row label="Server">
              <span className="text-text-muted">Not configured</span>
            </Row>
          ) : (
            <>
              <Row label="Address">
                <span className="data">{endpointLabel(server.data.endpoint)}</span>
              </Row>
              <Row label="CA fingerprint">
                <Fingerprint value={server.data.endpoint.ca_fingerprint} full />
              </Row>
              <Row label="Server version">
                <span className="text-text-muted">
                  {app.data?.server_version ?? 'Not reported by the server'}
                </span>
              </Row>
            </>
          )}
        </dl>
      </Panel>

      <Panel title="Operator key">
        <dl className="m-0">
          {identity.data === undefined ? (
            <Row label="Fingerprint">
              <Pending error={identity.error} />
            </Row>
          ) : identity.data.type === 'Missing' ? (
            <Row label="Fingerprint">
              <span className="text-text-muted">No operator key on this device</span>
            </Row>
          ) : (
            <>
              <Row label="Fingerprint">
                <Fingerprint value={identity.data.public_key.fingerprint} full />
              </Row>
              <Row label="Algorithm">ML-DSA-87</Row>
              <Row label="Stored in">{keyStoreLabel(identity.data.store)}</Row>
            </>
          )}
        </dl>
      </Panel>

      <Panel title="Licences">
        <dl className="m-0">
          <Row label="Arbiter">Apache-2.0</Row>
          <Row label="Space Grotesk, Geologica">SIL Open Font License 1.1</Row>
          <Row label="Made by">3sigmas</Row>
        </dl>
      </Panel>
    </div>
  );
}
