import { afterEach, describe, expect, it } from 'vitest';

import { createLogger, defaultLogLevel, type LogRecord, setLogLevel, setLogSink } from './log';

describe('log', () => {
  const records: LogRecord[] = [];
  const previous = setLogSink((r) => records.push(r));

  afterEach(() => {
    records.length = 0;
    setLogLevel('debug');
  });

  it('emits scoped records at or above the minimum level', () => {
    setLogLevel('info');
    const log = createLogger('vault').child('gate');
    log.debug('hidden');
    log.info('unsealed', { operatorId: 3 });
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ level: 'info', scope: 'vault:gate', message: 'unsealed', fields: { operatorId: 3 } });
  });

  it('drops debug and info by default in production builds', () => {
    expect(defaultLogLevel(true)).toBe('debug');
    setLogLevel(defaultLogLevel(false));
    const log = createLogger('prod');
    log.debug('hidden');
    log.info('hidden');
    log.warn('shown');
    log.error('shown');
    expect(records.map((r) => r.level)).toEqual(['warn', 'error']);
  });

  it('redacts secret-looking field names', () => {
    createLogger('t').warn('x', { passphrase: 'hunter2', bootstrapToken: 'abc', count: 1 });
    expect(records[0]?.fields).toEqual({ passphrase: '[redacted]', bootstrapToken: '[redacted]', count: 1 });
  });

  it('restores the sink', () => {
    expect(typeof setLogSink(previous)).toBe('function');
    setLogSink((r) => records.push(r));
  });
});
