import { Link } from '@tanstack/react-router';
import { TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';

import { PageFrame } from '@/app/PageFrame';
import { SessionShell } from '@/app/SessionShell';
import { ArbiterMark } from '@/components/brand/ArbiterMark';
import { Fingerprint } from '@/components/data/Hash';
import { BackArrow, backLinkClasses, ScreenBar } from '@/components/shell/ScreenBar';
import { Badge } from '@/components/ui/Badge';
import { Panel } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { ForgetServerButton } from '@/features/connection/ForgetServerButton';
import { describeError, endpointLabel, keyStoreLabel, platformLabel } from '@/features/session/errors';
import { useAppInfo, useIdentity, useServerInfo, useSessionReady } from '@/features/session/queries';

/**
 * `/about`, shown as Settings: the operator key, the server, the app's
 * version and its technical details. Inside the app shell when the session
 * is ready, standalone (with a back arrow) otherwise.
 */
export function AboutPage() {
  const ready = useSessionReady();
  if (ready) {
    return (
      <SessionShell>
        <ScreenBar title="Settings" />
        <SettingsContent />
      </SessionShell>
    );
  }
  return (
    <PageFrame width="wide">
      <ScreenBar
        title="Settings"
        back={
          <Link to="/" aria-label="Back" className={backLinkClasses}>
            <BackArrow />
          </Link>
        }
      />
      <SettingsContent />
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

function SettingsContent() {
  const app = useAppInfo();
  const server = useServerInfo();
  const identity = useIdentity();

  return (
    <div className="flex flex-col gap-5">
      <Panel title="Your operator key">
        <dl className="m-0">
          {identity.data === undefined ? (
            <Row label="Fingerprint">
              <Pending error={identity.error} />
            </Row>
          ) : identity.data.type === 'Missing' ? (
            <Row label="Fingerprint">
              <span className="text-text-muted">This device has no operator key yet</span>
            </Row>
          ) : (
            <>
              <Row label="Fingerprint">
                <Fingerprint value={identity.data.public_key.fingerprint} full />
              </Row>
              <Row label="Stored in">{keyStoreLabel(identity.data.store)}</Row>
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
              <span className="text-text-muted">Not set up</span>
            </Row>
          ) : (
            <>
              <Row label="Address">
                <span className="data">{endpointLabel(server.data.endpoint)}</span>
              </Row>
              <Row label="Certificate fingerprint">
                <Fingerprint value={server.data.endpoint.ca_fingerprint} full />
              </Row>
              <Row label="Server version">
                <span className="text-text-muted">{app.data?.server_version ?? 'Not reported by the server'}</span>
              </Row>
            </>
          )}
        </dl>
      </Panel>

      <Panel title="Arbiter">
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <ArbiterMark height={40} />
            <div className="flex flex-col">
              <span className="text-md font-semibold">Arbiter</span>
              <span className="text-sm text-text-secondary">Made by 3sigmas</span>
            </div>
            <span className="data ml-auto text-sm text-text-secondary">
              {app.data === undefined ? <Pending error={app.error} /> : `v${app.data.app_version}`}
            </span>
          </div>
          <dl className="m-0">
            <Row label="Licence">Apache-2.0</Row>
            <Row label="Fonts">Space Grotesk and Geologica, SIL Open Font License 1.1</Row>
          </dl>
        </div>
      </Panel>

      {app.data !== undefined && (
        <Panel title="Technical details" description="For support and bug reports.">
          <dl className="m-0">
            <Row label="Build">
              <span className="data">{app.data.git_commit}</span>
            </Row>
            <Row label="Tauri">
              <span className="data">{app.data.tauri_version}</span>
            </Row>
            <Row label="App ID">
              <span className="data">{app.data.identifier}</span>
            </Row>
            <Row label="Platform">{platformLabel(app.data.platform)}</Row>
            <Row label="Key storage">
              <span className="inline-flex flex-wrap items-center gap-2">
                {keyStoreLabel(app.data.keystore)}
                {app.data.keystore === 'DevFile' && (
                  <Badge tone="warning" icon={<TriangleAlert aria-hidden />}>
                    Development only
                  </Badge>
                )}
              </span>
            </Row>
            {identity.data?.type === 'Present' && <Row label="Key algorithm">ML-DSA-87</Row>}
            <Row label="Protocol version">
              <span className="data">{app.data.proto_revision}</span>
            </Row>
          </dl>
        </Panel>
      )}
    </div>
  );
}
