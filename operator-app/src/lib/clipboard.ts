/**
 * Copy text to the clipboard. Resolves to false instead of throwing when the
 * platform refuses (no permission, no secure context).
 *
 * One seam for the whole app: if the webview's Clipboard API turns out to be
 * unreliable under Tauri, swap this for `@tauri-apps/plugin-clipboard-manager`
 * here only. Never copy secrets (passphrases, tokens) with it.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
