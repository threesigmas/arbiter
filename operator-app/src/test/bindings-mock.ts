/**
 * A stand-in for `@/bindings` in tests:
 *
 *   vi.mock('@/bindings', async () => (await import('@/test/bindings-mock')).bindingsModule);
 *
 * Every command is a `vi.fn` that, unless a test sets it, resolves to an
 * `Internal` error (so a test can't pass by accident). `emitEvent` delivers a
 * payload to the listeners registered through `events.*.listen`.
 */
import { vi } from 'vitest';

import type * as Bindings from '@/bindings';
import type { AppError } from '@/lib/ipc';

type Commands = typeof Bindings.commands;
type CommandName = keyof Commands;
type EventName = keyof typeof Bindings.events;

type Result<T> = { status: 'ok'; data: T } | { status: 'error'; error: AppError };

export const ok = <T>(data: T): Result<T> => ({ status: 'ok', data });
export const err = (error: AppError): Result<never> => ({ status: 'error', error });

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

const EVENT_NAMES = [
  'calloutAdded',
  'calloutRemoved',
  'connectionStateChanged',
  'vaultStateChanged',
] as const satisfies readonly EventName[];

type Handler = (event: { event: string; id: number; payload: unknown }) => void;

const handlers = new Map<EventName, Set<Handler>>(EVENT_NAMES.map((n) => [n, new Set<Handler>()]));

/** Unlisten spies, one per `listen` call, in call order. */
export const unlistenSpies: ReturnType<typeof vi.fn>[] = [];

function makeEvent(name: EventName) {
  return {
    listen: vi.fn((cb: Handler) => {
      handlers.get(name)?.add(cb);
      const unlisten = vi.fn(() => {
        handlers.get(name)?.delete(cb);
      });
      unlistenSpies.push(unlisten);
      return Promise.resolve(unlisten);
    }),
  };
}

const notMocked = (name: string) => () =>
  Promise.resolve(err({ type: 'Internal', message: `command ${name} not mocked` }));

const mockCommands = Object.fromEntries(COMMAND_NAMES.map((name) => [name, vi.fn(notMocked(name))])) as unknown as {
  [K in CommandName]: ReturnType<typeof vi.fn<Commands[K]>>;
};

const mockEvents = Object.fromEntries(EVENT_NAMES.map((name) => [name, makeEvent(name)])) as unknown as {
  [K in EventName]: { listen: ReturnType<typeof vi.fn> };
};

/** The module object handed to `vi.mock('@/bindings', …)`. */
export const bindingsModule = { commands: mockCommands, events: mockEvents };

/** Typed access to the command mocks. */
export const commandMocks = mockCommands;

/** Deliver an event payload to every registered listener. */
export function emitEvent(name: EventName, payload: unknown): void {
  for (const cb of [...(handlers.get(name) ?? [])]) cb({ event: name, id: 0, payload });
}

/** Number of live listeners for an event. */
export function listenerCount(name: EventName): number {
  return handlers.get(name)?.size ?? 0;
}

/** Reset every command to "not mocked", drop listeners. Call in `beforeEach`. */
export function resetBindingsMock(): void {
  for (const name of COMMAND_NAMES) {
    const fn = mockCommands[name] as unknown as ReturnType<typeof vi.fn<() => Promise<Result<never>>>>;
    fn.mockReset();
    fn.mockImplementation(notMocked(name));
  }
  for (const name of EVENT_NAMES) {
    handlers.get(name)?.clear();
    const listen = mockEvents[name].listen;
    listen.mockClear();
  }
  unlistenSpies.length = 0;
}
