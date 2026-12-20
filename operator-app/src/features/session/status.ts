import { useEffect, useState } from 'react';

import type { ConnectionState_Serialize, RetryPlan, VaultState } from '@/bindings';
import type { Status } from '@/components/ui/Badge';

import { endpointLabel, vaultStateLabel } from './errors';

/**
 * State → StatusPill props. Status chips are never green: a
 * healthy state is neutral; warnings and errors carry their signal colour,
 * and every pill has an icon and a label.
 */
export interface StatusView {
  status: Status;
  label: string;
}

export function connectionStatus(state: ConnectionState_Serialize | undefined): StatusView {
  if (state === undefined) return { status: 'pending', label: 'Checking' };
  switch (state.type) {
    case 'NotConfigured':
      return { status: 'inactive', label: 'Not set up' };
    case 'Disconnected':
      return { status: 'inactive', label: 'Disconnected' };
    case 'Connecting':
      return { status: 'pending', label: state.attempt > 1 ? 'Reconnecting' : 'Connecting' };
    case 'Authenticating':
      return { status: 'pending', label: 'Authenticating' };
    case 'Connected':
      return { status: 'inactive', label: `Connected · ${endpointLabel(state.server)}` };
    case 'Error':
      return state.retry === null
        ? { status: 'error', label: 'Connection error' }
        : { status: 'warning', label: 'Reconnecting' };
  }
}

export function vaultStatus(vault: VaultState): StatusView {
  const label = vaultStateLabel(vault);
  switch (vault.type) {
    case 'Unsealed':
      return { status: 'inactive', label };
    case 'Sealed':
    case 'Unbootstrapped':
      return { status: 'warning', label };
    case 'Error':
      return { status: 'error', label };
  }
}

/** Current time, re-read every `intervalMs` (for live countdowns). */
export function useNow(intervalMs = 1000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => {
      setNow(new Date());
    }, intervalMs);
    return () => {
      window.clearInterval(id);
    };
  }, [intervalMs]);
  return now;
}

/** "Retrying in 8 s · attempt 3" / "Retrying now · attempt 3". */
export function retryText(plan: RetryPlan, now: Date): string {
  const seconds = Math.ceil((new Date(plan.at).getTime() - now.getTime()) / 1000);
  const when = Number.isFinite(seconds) && seconds > 0 ? `in ${String(seconds)} s` : 'now';
  return `Retrying ${when} · attempt ${String(plan.attempt)}`;
}
