import type { Callout_Serialize } from '@/bindings';
import { Fingerprint } from '@/components/data/Hash';
import { Timestamp } from '@/components/data/Timestamp';

import { calloutName } from './respond';

/**
 * The request's data: client name (hero), version, description, key
 * fingerprint, time received. One callout kind exists today
 * (`SdkClientConnection`); a new kind needs its own layout here.
 */
export function CalloutDetails({ callout, headingLevel = 'p' }: { callout: Callout_Serialize; headingLevel?: 'p' | 'h2' }) {
  const Heading = headingLevel;
  const { info } = callout;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Heading className="m-0 text-xl font-semibold leading-snug break-words">{calloutName(callout)}</Heading>
        {info.version !== null && info.version !== '' && (
          <p className="m-0 text-sm text-text-secondary">
            Version <span className="data">{info.version}</span>
          </p>
        )}
        {info.description !== null && info.description !== '' && (
          <p className="m-0 text-sm text-text-secondary">{info.description}</p>
        )}
      </div>
      <dl className="m-0 flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <dt className="text-xs text-text-muted">Public key fingerprint (SHA-256)</dt>
          <dd className="m-0 text-md">
            <Fingerprint value={callout.public_key.fingerprint} full />
          </dd>
        </div>
        <div className="flex flex-col gap-1">
          <dt className="text-xs text-text-muted">Received</dt>
          <dd className="m-0 text-sm">
            <Timestamp value={callout.received_at} format="time" />
          </dd>
        </div>
      </dl>
    </div>
  );
}
