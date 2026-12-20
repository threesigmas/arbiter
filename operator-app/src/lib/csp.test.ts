import { getNonce } from 'get-nonce';
import { afterEach, describe, expect, it } from 'vitest';

import { installStyleNonce, readStyleNonce, STYLE_NONCE_META } from './csp';

function withMeta(content: string): Document {
  const doc = document.implementation.createHTMLDocument('t');
  const meta = doc.createElement('meta');
  meta.name = STYLE_NONCE_META;
  meta.content = content;
  doc.head.append(meta);
  return doc;
}

describe('style nonce', () => {
  afterEach(() => {
    document.head.innerHTML = '';
  });

  it('ignores a missing meta and the unreplaced Tauri token', () => {
    expect(readStyleNonce(document.implementation.createHTMLDocument('t'))).toBeNull();
    expect(readStyleNonce(withMeta('__TAURI_STYLE_NONCE__'))).toBeNull();
    expect(readStyleNonce(withMeta('  '))).toBeNull();
    expect(installStyleNonce(withMeta('__TAURI_STYLE_NONCE__'))).toBe(false);
  });

  it('hands the injected nonce to get-nonce (used by react-style-singleton)', () => {
    expect(installStyleNonce(withMeta('7215329148337640597'))).toBe(true);
    expect(getNonce()).toBe('7215329148337640597');
  });
});
