import type {
  Callout_Serialize,
  ConnectionState_Serialize,
  IdentityStatus,
  ServerEndpoint,
  ServerInfo,
  VaultState,
} from '@/bindings';

export const FINGERPRINT = 'ab'.repeat(32);
export const CA_FINGERPRINT = 'cd'.repeat(32);

export const endpoint: ServerEndpoint = { host: '127.0.0.1', port: 50051, ca_fingerprint: CA_FINGERPRINT };
export const serverInfo: ServerInfo = { endpoint, has_bootstrap_token: false };

export const identityPresent: IdentityStatus = {
  type: 'Present',
  public_key: { algorithm: 'MlDsa87', fingerprint: FINGERPRINT, public_key_b64: 'AAAA' },
  store: 'SecretService',
};
export const identityMissing: IdentityStatus = { type: 'Missing' };

export const since = '2026-12-18T09:30:00Z';

export const connected = (vault: VaultState | 'ready'): ConnectionState_Serialize => ({
  type: 'Connected',
  server: endpoint,
  since,
  phase: vault === 'ready' ? { type: 'Ready' } : { type: 'VaultGate', vault },
});

export const ready = connected('ready');
export const sealed = connected({ type: 'Sealed' });

export const connectionError = (
  error: Extract<ConnectionState_Serialize, { type: 'Error' }>['error'],
  retry: Extract<ConnectionState_Serialize, { type: 'Error' }>['retry'] = null,
): ConnectionState_Serialize => ({ type: 'Error', server: endpoint, error, retry });

export const callout = (id: string, name = 'Trading bot'): Callout_Serialize => ({
  type: 'SdkClientConnection',
  id,
  public_key: { algorithm: 'MlDsa87', fingerprint: id.padEnd(64, '0').slice(0, 64), public_key_b64: 'AAAA' },
  info: { name, description: 'Rebalances the treasury', version: '1.2.3' },
  received_at: '2026-12-18T09:41:07Z',
});
