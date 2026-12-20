/**
 * CSP glue for runtime `<style>` elements.
 *
 * The app's CSP has `style-src 'self'` with no `'unsafe-inline'`. Radix
 * dialogs, popovers and selects lock scrolling through
 * `react-remove-scroll`, which injects a `<style>` element at runtime via
 * `react-style-singleton`. That element is allowed only if it carries the
 * page's style nonce.
 *
 * Tauri replaces every `__TAURI_STYLE_NONCE__` in the served index.html with
 * a fresh nonce per page load and adds `'nonce-…'` to `style-src`. index.html
 * exposes it in `<meta name="arbiter-style-nonce">`; this module hands it to
 * `get-nonce`, which `react-style-singleton` reads when it creates the
 * element. Call it before the first render.
 *
 * Outside a Tauri production build (Vite dev server, tests) the token is
 * left as is and no CSP applies, so nothing is set.
 */
import { setNonce } from 'get-nonce';

export const STYLE_NONCE_META = 'arbiter-style-nonce';
const UNREPLACED = '__TAURI_STYLE_NONCE__';

/** The page's style nonce, or `null` if Tauri did not inject one. */
export function readStyleNonce(doc: Document = document): string | null {
  const meta = doc.querySelector<HTMLMetaElement>(`meta[name="${STYLE_NONCE_META}"]`);
  const nonce = meta?.content.trim() ?? '';
  return nonce === '' || nonce === UNREPLACED ? null : nonce;
}

/** Makes runtime `<style>` elements carry the page's nonce. Returns whether one was found. */
export function installStyleNonce(doc: Document = document): boolean {
  const nonce = readStyleNonce(doc);
  if (nonce === null) return false;
  setNonce(nonce);
  return true;
}
