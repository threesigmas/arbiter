import { useEffect, useState } from 'react';

import type { ConnectionState_Serialize, RetryPlan, VaultState } from '@/bindings';
import type { Status } from '@/components/ui/Badge';
import type { ConnectionIndicator, VaultIndicator } from '@/components/shell/StatusBar';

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
      return { status: 'pending', label: 'Signing in' };
    case 'Connected':
      return { status: 'inactive', label: 'Connected' };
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

/**
 * Footer status bar: the connection's dot, label and detail. The dot pulses
 * slowly while connected, fast while connecting or reconnecting, and is
 * still when idle or offline.
 */
export function connectionIndicator(state: ConnectionState_Serialize | undefined): ConnectionIndicator {
  if (state === undefined) return { tone: 'progress', label: 'Checking…', pulse: 'none' };
  switch (state.type) {
    case 'NotConfigured':
      return { tone: 'off', label: 'Not set up', pulse: 'none' };
    case 'Disconnected':
      return { tone: 'off', label: 'Disconnected', pulse: 'none' };
    case 'Connecting':
      return state.attempt > 1
        ? { tone: 'warning', label: 'Reconnecting…', detail: `attempt ${String(state.attempt)}`, pulse: 'fast' }
        : { tone: 'progress', label: 'Connecting…', detail: endpointLabel(state.server), pulse: 'fast' };
    case 'Authenticating':
      return { tone: 'progress', label: 'Signing in…', detail: endpointLabel(state.server), pulse: 'fast' };
    case 'Connected':
      return { tone: 'ok', label: 'Connected', detail: endpointLabel(state.server), pulse: 'slow' };
    case 'Error':
      if (state.retry !== null) {
        return { tone: 'warning', label: 'Reconnecting…', detail: `attempt ${String(state.retry.attempt)}`, pulse: 'fast' };
      }
      return {
        tone: 'error',
        label: 'Offline',
        ...(state.server === null ? {} : { detail: endpointLabel(state.server) }),
        pulse: 'none',
      };
  }
}

/** Footer status bar: the vault's icon and words. */
export function vaultIndicator(vault: VaultState): VaultIndicator {
  switch (vault.type) {
    case 'Unsealed':
      return { tone: 'neutral', icon: 'unlocked', label: 'Vault unlocked' };
    case 'Sealed':
      return { tone: 'warning', icon: 'locked', label: 'Vault locked' };
    case 'Unbootstrapped':
      return { tone: 'warning', icon: 'setup', label: 'Vault not set up' };
    case 'Error':
      return { tone: 'error', icon: 'error', label: 'Vault error' };
  }
}

/**
 * Where clicking the footer's connection takes the operator: `retry` when a
 * reconnect is scheduled or the connection failed (try now), `connect` when
 * idle (the connection screen), otherwise `settings` (the server details).
 */
export type ConnectionAction = 'retry' | 'connect' | 'settings';

export function connectionAction(state: ConnectionState_Serialize | undefined): ConnectionAction {
  switch (state?.type) {
    case 'Error':
      return 'retry';
    case 'Disconnected':
    case 'NotConfigured':
      return 'connect';
    case 'Connecting':
    case 'Authenticating':
    case 'Connected':
    case undefined:
      return 'settings';
  }
}

/** The action's words for assistive technology. */
export const CONNECTION_ACTION_LABEL: Record<ConnectionAction, string> = {
  retry: 'Retry now',
  connect: 'Open the connection screen',
  settings: 'Open settings',
};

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
