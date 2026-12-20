/**
 * Tiny typed logger. No dependencies, console sink by default.
 *
 *   const log = createLogger('vault');
 *   log.info('unseal started', { operatorId: 3 });
 *
 * NEVER hand it secrets: no passphrases, unseal shares, bootstrap tokens,
 * private keys, mnemonics, auth challenges or signatures. Log ids, counts and
 * states only. Logs can end up in the webview console, crash reports and
 * screenshots. As a last line of defence, fields whose *names* look secret
 * (see SECRET_KEY) are replaced with "[redacted]", but do not rely on that:
 * the message string and differently named fields are logged as given.
 *
 * This is the app's only console path: ESLint `no-console` bans `console.*`
 * everywhere else. Production builds emit `warn` and `error` only.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/** Structured fields: flat, primitive values only. */
export type LogValue = string | number | boolean | bigint | null | undefined;
export type LogFields = Readonly<Record<string, LogValue>>;

export interface LogRecord {
  level: LogLevel;
  scope: string;
  message: string;
  fields: LogFields;
  time: Date;
}

export type LogSink = (record: LogRecord) => void;

export interface Logger {
  debug: (message: string, fields?: LogFields) => void;
  info: (message: string, fields?: LogFields) => void;
  warn: (message: string, fields?: LogFields) => void;
  error: (message: string, fields?: LogFields) => void;
  /** A logger whose scope is `parent:child`. */
  child: (scope: string) => Logger;
}

const RANK: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

/** Field names that are always redacted. */
export const SECRET_KEY = /passw|passphrase|secret|mnemonic|seed|private|bootstrap|unseal|shares?$|signature|challenge|token$|key$/i;

const consoleSink: LogSink = ({ level, scope, message, fields }) => {
  const args: unknown[] = [`[${scope}] ${message}`];
  if (Object.keys(fields).length > 0) args.push(fields);
  // eslint-disable-next-line no-console -- the one console sink (module docs)
  console[level](...args);
};

/** Default minimum level: everything in dev, `warn` and above in production. */
export function defaultLogLevel(dev: boolean): LogLevel {
  return dev ? 'debug' : 'warn';
}

let minLevel: LogLevel = defaultLogLevel(import.meta.env.DEV);
let sink: LogSink = consoleSink;

/** Lowest level that is emitted (default: `defaultLogLevel`). */
export function setLogLevel(level: LogLevel): void {
  minLevel = level;
}

/** Replace the sink (tests, or forwarding to the Tauri log plugin). Returns the previous one. */
export function setLogSink(next: LogSink): LogSink {
  const previous = sink;
  sink = next;
  return previous;
}

function redact(fields: LogFields): LogFields {
  const out: Record<string, LogValue> = {};
  for (const [k, v] of Object.entries(fields)) out[k] = SECRET_KEY.test(k) ? '[redacted]' : v;
  return out;
}

export function createLogger(scope: string): Logger {
  const emit = (level: LogLevel) => (message: string, fields: LogFields = {}) => {
    if (RANK[level] < RANK[minLevel]) return;
    sink({ level, scope, message, fields: redact(fields), time: new Date() });
  };
  return {
    debug: emit('debug'),
    info: emit('info'),
    warn: emit('warn'),
    error: emit('error'),
    child: (child) => createLogger(`${scope}:${child}`),
  };
}

/** App-wide root logger. Prefer `log.child('feature')`. */
export const log = createLogger('arbiter');
