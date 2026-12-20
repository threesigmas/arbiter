import type { RetryPlan } from '@/bindings';
import { type BootState, type BootTarget, resolveBootTarget } from '@/features/session/boot';
import { describeConnectionError, describeError, type ErrorCopy } from '@/features/session/errors';

/** What the splash shows for a given state. Pure, so every variant is unit-tested. */
export interface BootView {
  /** Status line under the mark. */
  status: string;
  /** Booting is done: play the reveal, then go to `target`. */
  ready: boolean;
  target?: BootTarget;
  /** Replaces the mark. `retry` is the scheduled automatic reconnect, if any. */
  error?: ErrorCopy & { kind: 'connection' | 'load'; retry: RetryPlan | null };
  /** Configured but idle: the splash starts connecting. */
  shouldConnect: boolean;
}

export interface BootInput {
  state: BootState | undefined;
  /** Reading identity / server / connection failed. */
  loadError?: unknown;
}

export function bootView({ state, loadError }: BootInput): BootView {
  if (loadError !== undefined && loadError !== null) {
    return {
      status: '',
      ready: false,
      error: { ...describeError(loadError), kind: 'load', retry: null },
      shouldConnect: false,
    };
  }
  if (state === undefined) return { status: 'Starting', ready: false, shouldConnect: false };

  const target = resolveBootTarget(state);
  const connection = state.connection;
  if (target === '/onboarding' || target === '/onboarding/server') {
    return { status: 'Starting', ready: true, target, shouldConnect: false };
  }
  switch (connection.type) {
    case 'NotConfigured':
      // Covered by the onboarding targets above; kept for exhaustiveness.
      return { status: 'Starting', ready: true, target, shouldConnect: false };
    case 'Disconnected':
      return { status: 'Connecting', ready: false, shouldConnect: true };
    case 'Connecting':
      return {
        status: connection.attempt > 1 ? `Connecting · attempt ${String(connection.attempt)}` : 'Connecting',
        ready: false,
        shouldConnect: false,
      };
    case 'Authenticating':
      return {
        status: connection.with_bootstrap_token ? 'Registering with bootstrap token' : 'Authenticating',
        ready: false,
        shouldConnect: false,
      };
    case 'Connected':
      return { status: 'Checking vault', ready: true, target, shouldConnect: false };
    case 'Error':
      return {
        status: '',
        ready: false,
        error: { ...describeConnectionError(connection.error, connection.server), kind: 'connection', retry: connection.retry },
        shouldConnect: false,
      };
  }
}
