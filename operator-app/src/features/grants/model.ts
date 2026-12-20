import type {
  EvmGrant_Serialize,
  EvmWallet,
  KnownToken,
  SdkClient_Serialize,
  SharedGrantSettings_Serialize,
  WalletAccessEntry,
} from '@/bindings';

import { formatAmount, formatPerWindow } from '@/lib/format';

import { ETH_DECIMALS, type TokenDecimals } from './grantForm';

/** A grant ending within this window is flagged as expiring. */
export const EXPIRING_SOON_MS = 7 * 24 * 60 * 60 * 1000;

const sameAddress = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The registry entry for `contract` on `chainId`, if Arbiter knows it. */
export function findToken(
  tokens: readonly KnownToken[] | undefined,
  chainId: string,
  contract: string,
): KnownToken | undefined {
  return tokens?.find((t) => t.chain_id === chainId && sameAddress(t.contract, contract));
}

/** `TokenDecimals` backed by the registry list. */
export function registryDecimals(tokens: readonly KnownToken[] | undefined): TokenDecimals {
  return (chainId, contract) => findToken(tokens, chainId, contract)?.decimals ?? null;
}

export type GrantTiming =
  | { state: 'active' }
  | { state: 'scheduled'; from: Date }
  | { state: 'expiring'; until: Date }
  | { state: 'expired'; until: Date };

/** Where `now` falls in a grant's validity window. */
export function grantTiming(shared: SharedGrantSettings_Serialize, now: Date): GrantTiming {
  const t = now.getTime();
  if (shared.valid_until !== null) {
    const until = new Date(shared.valid_until);
    if (until.getTime() <= t) return { state: 'expired', until };
    if (until.getTime() - t <= EXPIRING_SOON_MS) return { state: 'expiring', until };
  }
  if (shared.valid_from !== null) {
    const from = new Date(shared.valid_from);
    if (from.getTime() > t) return { state: 'scheduled', from };
  }
  return { state: 'active' };
}

/** A wallet access resolved to its wallet and client (either may be missing from the caches). */
export interface ResolvedAccess {
  access: WalletAccessEntry;
  wallet: EvmWallet | undefined;
  client: SdkClient_Serialize | undefined;
}

export function resolveAccesses(
  accesses: readonly WalletAccessEntry[] | undefined,
  wallets: readonly EvmWallet[] | undefined,
  clients: readonly SdkClient_Serialize[] | undefined,
): Map<number, ResolvedAccess> {
  const walletById = new Map((wallets ?? []).map((w) => [w.id, w]));
  const clientById = new Map((clients ?? []).map((c) => [c.id, c]));
  return new Map(
    (accesses ?? []).map((access) => [
      access.id,
      { access, wallet: walletById.get(access.wallet_id), client: clientById.get(access.sdk_client_id) },
    ]),
  );
}

/** A spending rule read as a sentence: "Payments bot may send ETH" + "up to 1.5 ETH per day". */
export interface GrantSentence {
  subject: string;
  limit: string;
}

function upTo(maxVolume: string, decimals: number, symbol: string, windowSecs: string): string {
  const { text } = formatAmount(maxVolume, decimals, { maxFractionDigits: decimals });
  return `up to ${text} ${symbol} ${formatPerWindow(windowSecs)}`;
}

/**
 * The rule in words, for its card's title. `appName` is the app the rule
 * belongs to (undefined when it is no longer listed). Unknown tokens are
 * named "a token" with limits in base units; the card shows the contract.
 */
export function grantSentence(
  grant: EvmGrant_Serialize,
  appName: string | undefined,
  tokens: readonly KnownToken[] | undefined,
): GrantSentence {
  const who = appName ?? 'This app';
  const { specific } = grant;
  switch (specific.type) {
    case 'EtherTransfer':
      return {
        subject: `${who} may send ETH`,
        limit: upTo(specific.limit.max_volume, ETH_DECIMALS, 'ETH', specific.limit.window_secs),
      };
    case 'TokenTransfer': {
      const token = findToken(tokens, grant.shared.chain_id, specific.token_contract);
      const symbol = token?.symbol ?? 'base units';
      const limits = specific.volume_limits.map((l) => upTo(l.max_volume, token?.decimals ?? 0, symbol, l.window_secs));
      return {
        subject: `${who} may send ${token === undefined ? 'a token' : token.symbol}`,
        limit: limits.length === 0 ? 'with no amount limit' : limits.join(' and '),
      };
    }
  }
}
