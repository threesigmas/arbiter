import { CircleAlert, Lock, LockOpen, ShieldQuestion } from 'lucide-react';

import { cn } from '@/lib/cn';

/**
 * The footer status bar: connection (a dot, its label, the server address),
 * the vault state and the app version. Presentational: the session shell
 * maps the typed connection and vault states onto these props
 * (features/session/status.ts), and /dev/design shows every state.
 *
 * Colour never carries a state alone: the dot always has its label, the
 * vault its icon and words.
 */

/** `ok` connected (the brand's positive signal), `progress` connecting, `warning` reconnecting, `error` offline, `off` idle. */
export type ConnectionTone = 'ok' | 'progress' | 'warning' | 'error' | 'off';

export interface ConnectionIndicator {
  tone: ConnectionTone;
  /** "Connected", "Reconnecting…", "Offline". */
  label: string;
  /** Muted text after the label: the server address, or the attempt. */
  detail?: string;
  /** Dot pulse: slow while connected, fast while connecting or reconnecting. */
  pulse: 'slow' | 'fast' | 'none';
}

export type VaultIcon = 'unlocked' | 'locked' | 'setup' | 'error';

export interface VaultIndicator {
  tone: 'neutral' | 'warning' | 'error';
  icon: VaultIcon;
  /** "Vault unlocked", "Vault locked", … */
  label: string;
}

export interface StatusBarProps {
  connection: ConnectionIndicator;
  vault?: VaultIndicator | undefined;
  /** App version, without the leading "v". */
  version?: string | undefined;
  /**
   * What clicking the connection does, said to assistive technology after
   * the visible text ("Open settings", "Retry now"). Without `onConnection`
   * the connection is plain text.
   */
  connectionAction?: string;
  onConnection?: () => void;
  className?: string;
}

const DOT_TONE: Record<ConnectionTone, string> = {
  ok: 'text-up',
  progress: 'text-text-secondary',
  warning: 'text-warning',
  error: 'text-down',
  off: 'text-text-muted',
};

const LABEL_TONE: Record<ConnectionTone, string> = {
  ok: 'text-text-secondary',
  progress: 'text-text-secondary',
  warning: 'text-warning',
  error: 'text-down',
  off: 'text-text-muted',
};

const VAULT_TONE: Record<VaultIndicator['tone'], string> = {
  neutral: 'text-text-secondary',
  warning: 'text-warning',
  error: 'text-down',
};

const VAULT_ICON = { unlocked: LockOpen, locked: Lock, setup: ShieldQuestion, error: CircleAlert } as const;

export function StatusBar({ connection, vault, version, connectionAction, onConnection, className }: StatusBarProps) {
  const content = (
    <>
      <span
        aria-hidden
        className={cn('app-status-dot', DOT_TONE[connection.tone])}
        data-pulse={connection.pulse === 'none' ? undefined : connection.pulse}
      />
      <span className={cn('truncate', LABEL_TONE[connection.tone])}>{connection.label}</span>
      {connection.detail !== undefined && (
        <span className="data hidden truncate text-text-muted @3xl/shell:inline">{connection.detail}</span>
      )}
      {connectionAction !== undefined && <span className="sr-only">. {connectionAction}</span>}
    </>
  );
  const VaultGlyph = vault === undefined ? undefined : VAULT_ICON[vault.icon];
  return (
    <div className={cn('flex h-full min-w-0 items-center gap-4 text-xs', className)}>
      <div aria-live="polite" className="flex min-w-0 items-center gap-4">
        {onConnection === undefined ? (
          <span className="flex min-w-0 items-center gap-2">{content}</span>
        ) : (
          <button
            type="button"
            onClick={onConnection}
            className="sg-pressable -mx-2 flex min-w-0 items-center gap-2 rounded-sm px-2 py-1 hover:bg-surface-hover focus-visible:focus-ring"
          >
            {content}
          </button>
        )}
        {vault !== undefined && VaultGlyph !== undefined && (
          <span className={cn('flex min-w-0 items-center gap-1', VAULT_TONE[vault.tone])}>
            <VaultGlyph aria-hidden className="size-[13px]" />
            <span className="truncate">{vault.label}</span>
          </span>
        )}
      </div>
      {version !== undefined && (
        <span className="data ml-auto hidden flex-none text-text-muted @3xl/shell:inline">v{version}</span>
      )}
    </div>
  );
}
