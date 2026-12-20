import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate } from '@tanstack/react-router';
import { Plus, ShieldCheck, TriangleAlert, X } from 'lucide-react';
import { type ComponentProps, type ReactNode, useId, useMemo, useState } from 'react';
import {
  type Control,
  Controller,
  type FieldPath,
  type Resolver,
  useFieldArray,
  useForm,
  type UseFormRegister,
  useWatch,
} from 'react-hook-form';

import type { KnownToken, SdkClientId, WalletAccessId } from '@/bindings';
import { Address, ChainId } from '@/components/data';
import { BackArrow, backLinkClasses, ScreenBar } from '@/components/shell/ScreenBar';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  Field,
  IconButton,
  Input,
  Notice,
  Panel,
  Presence,
  Select,
  StateSwap,
  type SelectOption,
  useToast,
} from '@/components/ui';
import { useSdkClients, useWalletAccess } from '@/features/clients/queries';
import { describeError } from '@/features/session/errors';
import { useSessionReady } from '@/features/session/queries';
import { useEvmWallets } from '@/features/wallets/queries';
import { linkClasses } from '@/features/wallets/ui';
import { appErrorOf } from '@/lib/ipc';
import { cn } from '@/lib/cn';
import { useListMotion } from '@/lib/listMotion';
import { chainName, formatPerWindow, parseUnits, truncateAddress, type WindowUnit, windowToSeconds } from '@/lib/format';

import {
  emptyGrantForm,
  ETH_DECIMALS,
  fieldForValidationPath,
  type GrantFormValues,
  type GrantKind,
  GWEI_DECIMALS,
  isAddress,
  limitDecimals,
  makeGrantSchema,
  type TokenDecimals,
  toNewEvmGrant,
  WINDOW_UNITS,
} from './grantForm';
import { findToken, registryDecimals } from './model';
import { useCreateEvmGrant, useKnownTokens } from './queries';

/** Chains offered as one-tap picks (the field accepts any id). */
const QUICK_CHAINS = ['1', '10', '137', '8453', '42161', '11155111'] as const;

const UNIT_OPTIONS: readonly SelectOption<WindowUnit>[] = WINDOW_UNITS.map((u) => ({ value: u, label: u }));

export interface NewGrantPageProps {
  /** `?clientId=` / `?walletAccessId=` from the URL. */
  prefill?: { clientId?: SdkClientId | undefined; walletAccessId?: WalletAccessId | undefined };
}

// ---------------------------------------------------------------------------
// Small form pieces

/** Text input with a unit suffix (`gwei`, `ETH`) inside the control, right-aligned in the data face. */
function UnitInput({ unit, ...props }: ComponentProps<typeof Input> & { unit: string }) {
  return (
    <div className="relative">
      <Input
        numeric
        autoComplete="off"
        spellCheck={false}
        {...props}
        className="pr-8"
        // Room for longer units such as "base units".
        style={{ paddingRight: `calc(${String(unit.length)}ch + 1.5rem)` }}
      />
      <span
        aria-hidden
        className="data pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-text-muted"
      >
        {unit}
      </span>
    </div>
  );
}

/** Number + unit for a sliding window; converted to whole seconds on submit. */
function WindowField({
  label,
  name,
  unitName,
  register,
  control,
  error,
  hint,
}: {
  label: string;
  name: FieldPath<GrantFormValues>;
  unitName: FieldPath<GrantFormValues>;
  register: UseFormRegister<GrantFormValues>;
  control: Control<GrantFormValues>;
  error: string | undefined;
  hint?: ReactNode;
}) {
  return (
    <Field label={label} error={error} {...(hint === undefined ? {} : { hint })}>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,9rem)] gap-2">
        <Input numeric inputMode="numeric" autoComplete="off" {...register(name)} />
        <Controller
          name={unitName}
          control={control}
          render={({ field }) => (
            <Select
              aria-label={`${label} unit`}
              options={UNIT_OPTIONS}
              value={field.value as WindowUnit}
              onValueChange={field.onChange}
              onBlur={field.onBlur}
            />
          )}
        />
      </div>
    </Field>
  );
}

function KindSwitch({ value, onChange }: { value: GrantKind; onChange: (kind: GrantKind) => void }) {
  const name = useId();
  const options: { kind: GrantKind; label: string; description: string }[] = [
    { kind: 'ether', label: 'ETH', description: 'ETH to the recipients you list' },
    { kind: 'token', label: 'A token', description: 'One ERC-20 token' },
  ];
  return (
    <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
      <legend className="mb-2 p-0 text-sm font-medium text-text-secondary">What it may send</legend>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {options.map((o) => (
          <label
            key={o.kind}
            className={cn(
              'sg-pressable flex min-h-touch cursor-pointer flex-col gap-1 rounded-md border px-4 py-3',
              'has-[:focus-visible]:focus-ring',
              value === o.kind ? 'border-text bg-surface-hover' : 'border-border-control hover:bg-surface-hover',
            )}
          >
            <input
              type="radio"
              name={name}
              value={o.kind}
              checked={value === o.kind}
              onChange={() => {
                onChange(o.kind);
              }}
              className="sr-only"
            />
            <span className="text-base font-medium text-text">{o.label}</span>
            <span className="text-sm text-text-muted">{o.description}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// ---------------------------------------------------------------------------
// Summary

/** `parseUnits` that returns null instead of throwing (summary only). */
function tryUnits(value: string, decimals: number): bigint | null {
  try {
    return value.trim() === '' ? null : parseUnits(value, decimals);
  } catch {
    return null;
  }
}

function tryWindow(value: string, unit: WindowUnit): string | null {
  try {
    return formatPerWindow(windowToSeconds(value, unit));
  } catch {
    return null;
  }
}

function SummaryRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 border-b border-border py-2 last:border-b-0">
      <dt className="data text-xs text-text-muted">{label}</dt>
      <dd className="m-0 min-w-0 text-sm break-words text-text">{children}</dd>
    </div>
  );
}

const muted = (text: string) => <span className="text-text-muted">{text}</span>;

function LimitSummary({
  amount,
  decimals,
  symbol,
  baseUnit,
  window,
}: {
  amount: string;
  decimals: number;
  symbol: string;
  baseUnit: string;
  window: string | null;
}) {
  const units = tryUnits(amount, decimals);
  if (units === null || window === null) return muted('Incomplete');
  return (
    <span className="flex flex-col">
      <span className="data">
        ≤ {amount.trim()} {symbol} <span className="font-sans text-text-secondary">{window}</span>
      </span>
      {decimals > 0 && (
        <span className="data text-xs text-text-muted">
          = {units.toString()} {baseUnit}
        </span>
      )}
    </span>
  );
}

function Summary({
  control,
  decimalsFor,
  token,
}: {
  control: Control<GrantFormValues>;
  decimalsFor: TokenDecimals;
  token: KnownToken | undefined;
}) {
  const v = useWatch({ control }) as GrantFormValues;
  const gas = (value: string) => {
    const wei = tryUnits(value, GWEI_DECIMALS);
    if (value.trim() === '') return muted('No cap');
    if (wei === null) return muted('Invalid');
    return (
      <span className="data">
        ≤ {value.trim()} gwei <span className="text-xs text-text-muted">= {wei.toString()} wei</span>
      </span>
    );
  };
  const chain = v.chainId.trim();
  const rateWindow = tryWindow(v.rateWindow, v.rateWindowUnit);
  const decimals = limitDecimals(v, decimalsFor);
  return (
    <dl className="m-0 flex flex-col">
      <SummaryRow label="Chain">{/^\d+$/.test(chain) ? <ChainId id={chain} /> : muted('Not set')}</SummaryRow>
      <SummaryRow label="Valid">
        {v.validFrom === '' && v.validUntil === '' ? (
          muted('No time limit')
        ) : (
          <span className="data">
            {v.validFrom === '' ? 'now' : v.validFrom.replace('T', ' ')} → {v.validUntil === '' ? 'no end' : v.validUntil.replace('T', ' ')}
          </span>
        )}
      </SummaryRow>
      <SummaryRow label="Max fee per gas">{gas(v.maxGasFeeGwei)}</SummaryRow>
      <SummaryRow label="Max priority fee per gas">{gas(v.maxPriorityFeeGwei)}</SummaryRow>
      <SummaryRow label="Transactions">
        {v.rateCount.trim() === '' && v.rateWindow.trim() === ''
          ? muted('No limit')
          : rateWindow === null || !/^\d+$/.test(v.rateCount.trim())
            ? muted('Incomplete')
            : <span className="data">≤ {v.rateCount.trim()} tx <span className="font-sans text-text-secondary">{rateWindow}</span></span>}
      </SummaryRow>
      {v.kind === 'ether' ? (
        <>
          <SummaryRow label="Recipients">
            {v.targets.filter((t) => isAddress(t.address)).length === 0
              ? muted('None yet')
              : v.targets
                  .filter((t) => isAddress(t.address))
                  .map((t, i) => (
                    <span key={i} className="data block">
                      {truncateAddress(t.address.trim())}
                    </span>
                  ))}
          </SummaryRow>
          <SummaryRow label="Amount limit">
            <LimitSummary
              amount={v.etherLimit}
              decimals={ETH_DECIMALS}
              symbol="ETH"
              baseUnit="wei"
              window={tryWindow(v.etherWindow, v.etherWindowUnit)}
            />
          </SummaryRow>
        </>
      ) : (
        <>
          <SummaryRow label="Token">
            {!isAddress(v.tokenContract) ? (
              muted('Not set')
            ) : token === undefined ? (
              <span className="data">{truncateAddress(v.tokenContract.trim())} (unknown)</span>
            ) : (
              <span className="data">{token.symbol}</span>
            )}
          </SummaryRow>
          <SummaryRow label="Recipient">
            {v.tokenTarget.trim() === '' ? 'Any recipient' : <span className="data">{truncateAddress(v.tokenTarget.trim())}</span>}
          </SummaryRow>
          <SummaryRow label="Amount limits">
            {v.volumeLimits.length === 0
              ? 'None'
              : v.volumeLimits.map((l, i) => (
                  <LimitSummary
                    key={i}
                    amount={l.amount}
                    decimals={decimals}
                    symbol={token?.symbol ?? 'base units'}
                    baseUnit="base units"
                    window={tryWindow(l.window, l.windowUnit)}
                  />
                ))}
          </SummaryRow>
        </>
      )}
    </dl>
  );
}

// ---------------------------------------------------------------------------
// Page

export function NewGrantPage({ prefill = {} }: NewGrantPageProps) {
  const navigate = useNavigate();
  const toast = useToast();
  const accesses = useWalletAccess();
  const wallets = useEvmWallets();
  const clients = useSdkClients();
  const tokens = useKnownTokens();
  const create = useCreateEvmGrant();
  const ready = useSessionReady();

  // Token limits are interpreted with the registry's decimals, so they must
  // not be entered or sent before the registry query has settled: otherwise
  // the same text could mean raw base units now and ×10^decimals later. If
  // the registry fails, the operator must explicitly opt into raw base units;
  // that choice is sticky (a later successful load does not reinterpret what
  // was typed), and every unit shown below follows the same `registry`.
  const [rawUnitsAcknowledged, setRawUnitsAcknowledged] = useState(false);
  const registry = rawUnitsAcknowledged ? undefined : tokens.data;
  const registrySettled = rawUnitsAcknowledged || tokens.isSuccess;

  const decimalsFor = useMemo(() => registryDecimals(registry), [registry]);
  // useForm reads its options on every render, so token limits are checked
  // with the registry's decimals once it has loaded.
  const resolver = useMemo<Resolver<GrantFormValues>>(() => zodResolver(makeGrantSchema(decimalsFor)), [decimalsFor]);

  const {
    register,
    control,
    handleSubmit,
    setValue,
    setError,
    setFocus,
    formState: { errors, isSubmitted },
  } = useForm<GrantFormValues>({
    resolver,
    defaultValues: emptyGrantForm({
      ...(prefill.clientId === undefined ? {} : { clientId: String(prefill.clientId) }),
      ...(prefill.walletAccessId === undefined ? {} : { walletAccessId: String(prefill.walletAccessId) }),
    }),
  });

  const targets = useFieldArray({ control, name: 'targets' });
  const limits = useFieldArray({ control, name: 'volumeLimits' });
  // Rows added after the form opened rise in; removed rows go at once (their inputs unregister).
  const targetRows = useListMotion(targets.fields, (f) => f.id).filter((r) => !r.leaving);
  const limitRows = useListMotion(limits.fields, (f) => f.id).filter((r) => !r.leaving);

  const [kind, clientIdValue, walletAccessId, chainIdValue, tokenContract, tokenTarget, volumeLimits] = useWatch({
    control,
    name: ['kind', 'clientId', 'walletAccessId', 'chainId', 'tokenContract', 'tokenTarget', 'volumeLimits'],
  });

  // Authorization: client → wallet access. A prefilled access implies its client.
  const accessById = new Map((accesses.data ?? []).map((a) => [String(a.id), a]));
  const clientId = clientIdValue !== '' ? clientIdValue : String(accessById.get(walletAccessId)?.sdk_client_id ?? '');
  const walletById = new Map((wallets.data ?? []).map((w) => [w.id, w]));
  const clientsWithAccess = new Set((accesses.data ?? []).map((a) => String(a.sdk_client_id)));
  const clientOptions: SelectOption[] = (clients.data ?? []).map((c) => ({
    value: String(c.id),
    label: c.info.name,
    description: clientsWithAccess.has(String(c.id)) ? `#${c.id}` : `#${c.id} · can’t use any wallet yet`,
  }));
  const clientAccesses = (accesses.data ?? []).filter((a) => String(a.sdk_client_id) === clientId);
  const accessOptions: SelectOption[] = clientAccesses.map((a) => {
    const wallet = walletById.get(a.wallet_id);
    return {
      value: String(a.id),
      label: wallet === undefined ? `Wallet #${a.wallet_id}` : truncateAddress(wallet.address),
      description: `Wallet #${a.wallet_id}`,
    };
  });

  // Token: registry entries for the chain; the contract field is the source of truth.
  const chainId = chainIdValue.trim();
  const chainTokens = (registry ?? []).filter((t) => t.chain_id === chainId);
  const selectedToken = findToken(registry, chainId, tokenContract.trim());
  const tokenOptions: SelectOption[] = chainTokens.map((t) => ({
    value: t.contract,
    label: `${t.symbol} · ${t.name}`,
    description: truncateAddress(t.contract),
  }));
  const unknownContract = isAddress(tokenContract) && registry !== undefined && selectedToken === undefined;
  const tokenUnit = selectedToken?.symbol ?? 'base units';
  const tokenAmountsBlocked = kind === 'token' && !registrySettled;

  const pickChain = (id: string) => {
    setValue('chainId', id, { shouldValidate: isSubmitted, shouldDirty: true });
  };

  const onSubmit = handleSubmit((values) => {
    if (values.kind === 'token' && !registrySettled) return;
    const grant = toNewEvmGrant(values, decimalsFor);
    create.mutate(grant, {
      onSuccess: (id) => {
        toast({ title: `Spending rule #${id} created`, tone: 'positive' });
        void navigate({ to: '/grants' });
      },
      onError: (error) => {
        const appError = appErrorOf(error);
        if (appError?.type === 'Validation') {
          const field = fieldForValidationPath(appError.field);
          const message = `Rejected by Arbiter: ${appError.message}.`;
          if (field !== null) {
            setError(field, { type: 'server', message });
            if (field !== 'targets') setFocus(field);
            return;
          }
          setError('root.server', { type: 'server', message });
        }
      },
    });
  });

  const rootError = errors.root?.server?.message;
  const submitError = create.isError && appErrorOf(create.error)?.type !== 'Validation' ? describeError(create.error) : null;
  const targetsError = errors.targets?.root?.message ?? errors.targets?.message;

  return (
    <div className="flex flex-col gap-6">
      <ScreenBar
        title="New spending rule"
        back={
          <Link to="/grants" search={{}} aria-label="Cancel and go back to spending rules" className={backLinkClasses}>
            <BackArrow />
          </Link>
        }
      />
      <p className="m-0 max-w-[64ch] text-sm text-text-secondary">
        A rule lets one app send one kind of payment from one wallet, within the limits you set. Anything outside every
        rule is refused.
      </p>

      <form
        noValidate
        onSubmit={(e) => {
          if (tokenAmountsBlocked) {
            e.preventDefault();
            return;
          }
          void onSubmit(e);
        }}
        className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="flex flex-col gap-6 lg:col-span-8">
          <Panel title="App and wallet">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="App" required>
                <Controller
                  name="clientId"
                  control={control}
                  render={({ field }) => (
                    <Select
                      options={clientOptions}
                      value={clientId}
                      onValueChange={(v) => {
                        field.onChange(v);
                        setValue('walletAccessId', '');
                      }}
                      onBlur={field.onBlur}
                      placeholder={clients.isPending ? 'Loading…' : 'Choose an app'}
                    />
                  )}
                />
              </Field>
              <Field
                label="Wallet"
                required
                error={errors.walletAccessId?.message}
                {...(clientId !== '' && accesses.isSuccess && clientAccesses.length === 0
                  ? {
                      hint: (
                        <>
                          This app can’t use any wallet yet.{' '}
                          <Link to="/clients/$clientId" params={{ clientId: Number(clientId) }} className={linkClasses}>
                            Add a wallet to it first
                          </Link>
                        </>
                      ),
                    }
                  : {})}
              >
                <Controller
                  name="walletAccessId"
                  control={control}
                  render={({ field }) => (
                    <Select
                      data
                      options={accessOptions}
                      value={field.value}
                      onValueChange={field.onChange}
                      onBlur={field.onBlur}
                      disabled={clientId === '' || accessOptions.length === 0}
                      placeholder={clientId === '' ? 'Choose an app first' : 'Choose a wallet'}
                    />
                  )}
                />
              </Field>
            </div>
            {(accesses.isError || clients.isError || wallets.isError) && (
              <Notice tone="negative" title="Couldn’t load apps and wallets" className="mt-4">
                {describeError(accesses.error ?? clients.error ?? wallets.error).message}
              </Notice>
            )}
          </Panel>

          <Panel title="Chain">
            <div className="flex flex-col gap-3">
              <Field
                label="Chain ID"
                required
                error={errors.chainId?.message}
                hint="Transactions must name exactly this chain."
              >
                <Input numeric inputMode="numeric" autoComplete="off" className="sm:max-w-[240px]" {...register('chainId')} />
              </Field>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Common chains">
                {QUICK_CHAINS.map((id) => (
                  <Button
                    key={id}
                    variant={chainId === id ? 'secondary' : 'ghost'}
                    aria-pressed={chainId === id}
                    className="h-auto min-h-touch px-3 py-2 text-sm"
                    onClick={() => {
                      pickChain(id);
                    }}
                  >
                    {chainName(id)} <span className="data text-text-muted">{id}</span>
                  </Button>
                ))}
              </div>
            </div>
          </Panel>

          <Panel title="Limits for every transaction" description="All optional. Leave a field empty for no limit.">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Valid from" error={errors.validFrom?.message} hint="Your local time.">
                <Input type="datetime-local" className="data" {...register('validFrom')} />
              </Field>
              <Field label="Valid until" error={errors.validUntil?.message} hint="Your local time.">
                <Input type="datetime-local" className="data" {...register('validUntil')} />
              </Field>
              <Field label="Max fee per gas" error={errors.maxGasFeeGwei?.message}>
                <UnitInput unit="gwei" placeholder="No cap" {...register('maxGasFeeGwei')} />
              </Field>
              <Field label="Max priority fee per gas" error={errors.maxPriorityFeeGwei?.message}>
                <UnitInput unit="gwei" placeholder="No cap" {...register('maxPriorityFeeGwei')} />
              </Field>
              <Field label="Transactions" error={errors.rateCount?.message} hint="At most this many per window.">
                <UnitInput unit="tx" inputMode="numeric" placeholder="No limit" {...register('rateCount')} />
              </Field>
              <WindowField
                label="Transaction window"
                name="rateWindow"
                unitName="rateWindowUnit"
                register={register}
                control={control}
                error={errors.rateWindow?.message}
              />
            </div>
          </Panel>

          <Panel title="What it allows">
            <div className="flex flex-col gap-5">
              <KindSwitch
                value={kind}
                onChange={(k) => {
                  setValue('kind', k, { shouldDirty: true });
                }}
              />

              {/* Ether ↔ token: the same pane in a new state. */}
              <StateSwap stateKey={kind}>
              {kind === 'ether' ? (
                <div className="flex flex-col gap-5">
                  <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
                    <legend className="mb-2 p-0 text-sm font-medium text-text-secondary">
                      Recipients <span className="font-normal text-text-muted">(at least one)</span>
                    </legend>
                    {targetRows.map(({ item: f, className: motion }, i) => (
                      <div key={f.id} className={cn('flex items-start gap-2', motion)}>
                        <Field
                          label={`Recipient ${i + 1}`}
                          error={errors.targets?.[i]?.address?.message}
                          className="min-w-0 flex-1"
                        >
                          <Input mono placeholder="0x…" autoComplete="off" spellCheck={false} {...register(`targets.${i}.address`)} />
                        </Field>
                        <IconButton
                          label={`Remove recipient ${i + 1}`}
                          icon={<X aria-hidden />}
                          className="mt-5"
                          disabled={targets.fields.length === 1}
                          onClick={() => {
                            targets.remove(i);
                          }}
                        />
                      </div>
                    ))}
                    {targetsError !== undefined && (
                      <p role="alert" className="m-0 text-xs text-down">
                        {targetsError}
                      </p>
                    )}
                    <Button
                      variant="ghost"
                      icon={<Plus aria-hidden />}
                      className="self-start"
                      onClick={() => {
                        targets.append({ address: '' });
                      }}
                    >
                      Add recipient
                    </Button>
                  </fieldset>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Field label="Amount limit" required error={errors.etherLimit?.message} hint="Total ETH sent per window.">
                      <UnitInput unit="ETH" placeholder="0.0" {...register('etherLimit')} />
                    </Field>
                    <WindowField
                      label="Amount window"
                      name="etherWindow"
                      unitName="etherWindowUnit"
                      register={register}
                      control={control}
                      error={errors.etherWindow?.message}
                    />
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-5">
                  {chainTokens.length > 0 ? (
                    <Field label="Known tokens" hint="Or enter any contract address below.">
                      <Select
                        options={tokenOptions}
                        value={selectedToken?.contract ?? ''}
                        onValueChange={(contract) => {
                          setValue('tokenContract', contract, { shouldValidate: isSubmitted, shouldDirty: true });
                        }}
                        placeholder="Choose a token"
                      />
                    </Field>
                  ) : (
                    registry !== undefined && (
                      <p className="m-0 text-sm text-text-muted">
                        Arbiter knows no tokens on chain <span className="data">{chainId === '' ? '—' : chainId}</span>.
                      </p>
                    )
                  )}
                  <Field label="Token contract" required error={errors.tokenContract?.message}>
                    <Input mono placeholder="0x…" autoComplete="off" spellCheck={false} {...register('tokenContract')} />
                  </Field>
                  {selectedToken !== undefined && (
                    <p className="m-0 -mt-3 text-sm text-text-secondary">
                      <span className="data font-medium text-text">{selectedToken.symbol}</span> {selectedToken.name} ·{' '}
                      <span className="data">{selectedToken.decimals}</span> decimals
                    </p>
                  )}
                  {tokens.isPending && !rawUnitsAcknowledged && (
                    <p role="status" className="m-0 text-sm text-text-muted">
                      Loading Arbiter’s list of known tokens. Amount limits can be entered once it is loaded.
                    </p>
                  )}
                  {tokens.isError && !rawUnitsAcknowledged && (
                    <Notice
                      tone="negative"
                      title="Couldn’t load Arbiter’s list of known tokens"
                      actions={
                        <Button
                          variant="secondary"
                          loading={tokens.isFetching}
                          onClick={() => {
                            void tokens.refetch();
                          }}
                        >
                          Retry
                        </Button>
                      }
                    >
                      {describeError(tokens.error).message} Without it, token decimals are unknown: amount limits can only
                      be entered in raw base units.
                      <Checkbox
                        label="Enter amount limits in raw base units"
                        description="1 means one indivisible unit of the token, not one whole token."
                        checked={false}
                        onCheckedChange={(checked) => {
                          if (checked === true) setRawUnitsAcknowledged(true);
                        }}
                      />
                    </Notice>
                  )}
                  <Presence show={rawUnitsAcknowledged}>
                    <Notice tone="warning" title="Limits in raw base units">
                      Arbiter’s list of known tokens was not available. Amount limits below are raw base units of the token.
                    </Notice>
                  </Presence>
                  <Presence show={unknownContract}>
                    <Notice tone="warning" title="Unknown contract">
                      Arbiter doesn’t know this token on this chain, so transfers of it will be refused. Limits
                      below are in raw base units.
                    </Notice>
                  </Presence>
                  <Field
                    label="Recipient"
                    error={errors.tokenTarget?.message}
                    hint={
                      tokenTarget.trim() === '' ? (
                        <Badge tone="warning" icon={<TriangleAlert aria-hidden />}>
                          Any recipient
                        </Badge>
                      ) : undefined
                    }
                  >
                    <Input mono placeholder="0x… (empty: any recipient)" autoComplete="off" spellCheck={false} {...register('tokenTarget')} />
                  </Field>
                  <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
                    <legend className="mb-2 p-0 text-sm font-medium text-text-secondary">
                      Amount limits{' '}
                      <span className="font-normal text-text-muted">
                        {registrySettled ? `(in ${tokenUnit})` : '(waiting for the list of known tokens)'}
                      </span>
                    </legend>
                    {limitRows.map(({ item: f, className: motion }, i) => (
                      <div key={f.id} className={cn('flex items-start gap-2', motion)}>
                        <div className="grid min-w-0 flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
                          <Field label={`Limit ${i + 1} amount`} error={errors.volumeLimits?.[i]?.amount?.message}>
                            <UnitInput
                              unit={registrySettled ? tokenUnit : '…'}
                              placeholder="0"
                              disabled={tokenAmountsBlocked}
                              {...register(`volumeLimits.${i}.amount`)}
                            />
                          </Field>
                          <WindowField
                            label={`Limit ${i + 1} window`}
                            name={`volumeLimits.${i}.window`}
                            unitName={`volumeLimits.${i}.windowUnit`}
                            register={register}
                            control={control}
                            error={errors.volumeLimits?.[i]?.window?.message}
                          />
                        </div>
                        <IconButton
                          label={`Remove limit ${i + 1}`}
                          icon={<X aria-hidden />}
                          className="mt-5"
                          onClick={() => {
                            limits.remove(i);
                          }}
                        />
                      </div>
                    ))}
                    <Presence show={volumeLimits.length === 0}>
                      <Notice tone="warning" title="No amount limit">
                        Any amount of this token can be transferred.
                      </Notice>
                    </Presence>
                    <Button
                      variant="ghost"
                      icon={<Plus aria-hidden />}
                      className="self-start"
                      onClick={() => {
                        limits.append({ amount: '', window: '1', windowUnit: 'days' });
                      }}
                    >
                      Add amount limit
                    </Button>
                  </fieldset>
                </div>
              )}
              </StateSwap>
            </div>
          </Panel>
        </div>

        <aside className="flex flex-col gap-4 lg:col-span-4">
          <Card className="flex flex-col gap-4 lg:sticky lg:top-6">
            <h2 className="m-0 flex items-center gap-2 text-xl font-semibold">
              <ShieldCheck aria-hidden className="size-5 text-text-muted" />
              Summary
            </h2>
            {walletAccessId !== '' && accessById.get(walletAccessId) !== undefined && (
              <SummaryRowStatic
                client={clients.data?.find((c) => String(c.id) === clientId)?.info.name}
                address={walletById.get(accessById.get(walletAccessId)?.wallet_id ?? -1)?.address}
              />
            )}
            <Summary control={control} decimalsFor={decimalsFor} token={selectedToken} />
            <Presence show={rootError !== undefined}>
              {rootError !== undefined && <Notice tone="negative" title="Arbiter refused the rule">{rootError}</Notice>}
            </Presence>
            <Presence show={submitError !== null}>
              {submitError !== null && <Notice tone="negative" title={submitError.title}>{submitError.message}</Notice>}
            </Presence>
            <Button
              type="submit"
              variant="primary"
              size="lg"
              loading={create.isPending}
              disabled={!ready || tokenAmountsBlocked}
            >
              Create rule
            </Button>
          </Card>
        </aside>
      </form>
    </div>
  );
}

function SummaryRowStatic({ client, address }: { client: string | undefined; address: string | undefined }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-base font-medium text-text">{client ?? 'Unknown app'}</span>
      {address !== undefined && <Address value={address} noun="wallet address" />}
    </div>
  );
}
