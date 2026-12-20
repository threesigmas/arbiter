import type { SdkClientId, WalletAccessId } from '@/bindings';

/** A positive integer id from a URL value (string or number), else undefined. */
export function parseId(value: unknown): number | undefined {
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
}

export interface GrantsSearch {
  /** Show only grants of this wallet access. */
  walletAccessId?: WalletAccessId;
}

/** `/grants?walletAccessId=3`; anything unparsable is dropped. */
export function validateGrantsSearch(search: Record<string, unknown>): GrantsSearch {
  const walletAccessId = parseId(search['walletAccessId']);
  return walletAccessId === undefined ? {} : { walletAccessId };
}

export interface NewGrantSearch {
  clientId?: SdkClientId;
  walletAccessId?: WalletAccessId;
}

/** `/grants/new?clientId=&walletAccessId=` prefill. */
export function validateNewGrantSearch(search: Record<string, unknown>): NewGrantSearch {
  const clientId = parseId(search['clientId']);
  const walletAccessId = parseId(search['walletAccessId']);
  return {
    ...(clientId === undefined ? {} : { clientId }),
    ...(walletAccessId === undefined ? {} : { walletAccessId }),
  };
}
