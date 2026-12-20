/**
 * Test helpers for the wallets, clients and grants screens. Tests mock the
 * generated bindings module, never `invoke`:
 *
 *   vi.mock('@/bindings', async () => (await import('@/features/wallets/testing')).bindingsMock());
 *
 * This file must not import `@/bindings` at runtime (only types), or the mock
 * factory would import the module it replaces.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { vi } from 'vitest';

import type {
  AppError_Serialize,
  commands as Commands,
  EvmGrant_Serialize,
  EvmWallet,
  KnownToken,
  SdkClient_Serialize,
  WalletAccessEntry,
} from '@/bindings';
import { ToastProvider } from '@/components/ui';

type CommandName = keyof typeof Commands;

const COMMAND_NAMES = [
  'appInfo',
  'windowReady',
  'identityStatus',
  'identityCreate',
  'serverParseUrl',
  'serverSave',
  'serverInfo',
  'serverForget',
  'connectionState',
  'connectionConnect',
  'connectionDisconnect',
  'connectionRetry',
  'calloutsList',
  'calloutRespond',
  'evmKnownTokens',
  'vaultState',
  'vaultUnseal',
  'vaultBootstrap',
  'sdkClientsList',
  'sdkClientRevoke',
  'walletAccessList',
  'walletAccessGrant',
  'walletAccessRevoke',
  'evmWalletsList',
  'evmWalletCreate',
  'evmGrantsList',
  'evmGrantCreate',
  'evmGrantDelete',
] as const satisfies readonly CommandName[];

/** Module shape for `vi.mock('@/bindings', …)`: every command is a `vi.fn()`. */
export function bindingsMock() {
  const commands = Object.fromEntries(COMMAND_NAMES.map((name) => [name, vi.fn()]));
  return { commands };
}

/** A command's success arm. */
export function ok<T>(data: T) {
  return Promise.resolve({ status: 'ok' as const, data });
}

/** A command's error arm. */
export function fail(error: AppError_Serialize) {
  return Promise.resolve({ status: 'error' as const, error });
}

/** Mocks for `connectionState` that report a full session (queries are gated on it). */
export function mockReadySession(commands: typeof Commands) {
  vi.mocked(commands.connectionState).mockImplementation(() =>
    ok({
      type: 'Connected',
      server: { host: '127.0.0.1', port: 50051, ca_fingerprint: 'ab'.repeat(32) },
      phase: { type: 'Ready' },
      since: '2026-12-18T09:00:00Z',
    }),
  );
}

// ---------------------------------------------------------------------------
// Fixtures

export const WALLETS: EvmWallet[] = [
  { id: 1, address: '0x52908400098527886E0F7030069857D2E4169EE7' },
  { id: 2, address: '0x8617E340B3D01FA5F11F306F4090FD50E238070D' },
  { id: 3, address: '0xde709f2102306220921060314715629080e2fb77' },
];

export const CLIENTS: SdkClient_Serialize[] = [
  {
    id: 7,
    public_key: { algorithm: 'MlDsa87', fingerprint: '0123456789abcdef'.repeat(4), public_key_b64: 'AAAA' },
    info: { name: 'Payments bot', description: 'Pays invoices', version: '1.4.0' },
    registered_at: '2026-12-01T10:00:00Z',
  },
  {
    id: 8,
    public_key: { algorithm: 'MlDsa87', fingerprint: 'fedcba9876543210'.repeat(4), public_key_b64: 'BBBB' },
    info: { name: 'Treasury sweeper', description: null, version: null },
    registered_at: '2026-12-10T10:00:00Z',
  },
];

/** Client 7 can use wallets 1 and 2; client 8 can use wallet 3. */
export const ACCESSES: WalletAccessEntry[] = [
  { id: 11, wallet_id: 1, sdk_client_id: 7 },
  { id: 12, wallet_id: 2, sdk_client_id: 7 },
  { id: 13, wallet_id: 3, sdk_client_id: 8 },
];

export const USDC: KnownToken = {
  name: 'USD Coin',
  symbol: 'USDC',
  decimals: 6,
  contract: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
  chain_id: '1',
};

export const DAI: KnownToken = {
  name: 'Dai Stablecoin',
  symbol: 'DAI',
  decimals: 18,
  contract: '0x6B175474E89094C44Da98b954EedeAC495271d0F',
  chain_id: '1',
};

export const TOKENS: KnownToken[] = [USDC, DAI];

export const ETHER_GRANT: EvmGrant_Serialize = {
  id: 21,
  shared: {
    wallet_access_id: 11,
    chain_id: '1',
    valid_from: null,
    valid_until: null,
    max_gas_fee_per_gas: '100000000000',
    max_priority_fee_per_gas: null,
    rate_limit: { count: 10, window_secs: '3600' },
  },
  specific: {
    type: 'EtherTransfer',
    targets: ['0x1111111111111111111111111111111111111111'],
    limit: { max_volume: '1500000000000000000', window_secs: '86400' },
  },
};

export const TOKEN_GRANT: EvmGrant_Serialize = {
  id: 22,
  shared: {
    wallet_access_id: 13,
    chain_id: '1',
    valid_from: null,
    valid_until: '2026-12-20T00:00:00Z',
    max_gas_fee_per_gas: null,
    max_priority_fee_per_gas: null,
    rate_limit: null,
  },
  specific: {
    type: 'TokenTransfer',
    token_contract: USDC.contract,
    target: null,
    volume_limits: [{ max_volume: '2500000000', window_secs: '604800' }],
  },
};

export const UNKNOWN_TOKEN_GRANT: EvmGrant_Serialize = {
  id: 23,
  shared: { ...TOKEN_GRANT.shared, valid_until: '2026-12-01T00:00:00Z' },
  specific: {
    type: 'TokenTransfer',
    token_contract: '0x9999999999999999999999999999999999999999',
    target: '0x2222222222222222222222222222222222222222',
    volume_limits: [{ max_volume: '123456789', window_secs: '3600' }],
  },
};

// ---------------------------------------------------------------------------
// Rendering

const PATHS = ['/wallets', '/clients', '/clients/$clientId', '/grants', '/grants/new'] as const;
export type TestPath = (typeof PATHS)[number];

/**
 * Renders `element` as the page at `path` inside a memory router (the other
 * dashboard routes render a "Route …" marker, so navigation is observable),
 * with a fresh QueryClient (no retries) and the toast provider.
 */
export async function renderPage(path: TestPath, element: ReactElement, url: string = path) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const rootRoute = createRootRoute({ component: Outlet });
  const routes = PATHS.map((p) =>
    createRoute({
      getParentRoute: () => rootRoute,
      path: p,
      component: p === path ? () => element : () => <p>Route {p}</p>,
    }),
  );
  const router = createRouter({
    routeTree: rootRoute.addChildren(routes),
    history: createMemoryHistory({ initialEntries: [url] }),
  });
  await router.load();
  const result = render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { ...result, router, queryClient };
}
