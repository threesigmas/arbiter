/**
 * Fail if the Tauri shell's lint configuration drifted from the server's.
 *
 * operator-app/src-tauri is its own Cargo workspace, so it cannot inherit
 * `[workspace.lints]` from server/Cargo.toml; it carries a verbatim copy
 * instead. This script compares, ignoring trailing whitespace:
 *
 * - every `[workspace.lints.*]` table (headers, entries and comments) of
 *   server/Cargo.toml and src-tauri/Cargo.toml;
 * - server/clippy.toml and src-tauri/clippy.toml.
 *
 *   pnpm lints:check
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const appRoot = resolve(dirname(new URL(import.meta.url).pathname), '..');
const repoRoot = resolve(appRoot, '..');

/** The `[workspace.lints*]` tables of a Cargo manifest, in order. */
export function lintTables(manifest: string): string[] {
  const out: string[] = [];
  let inLints = false;
  for (const raw of manifest.split('\n')) {
    const line = raw.trimEnd();
    const header = /^\s*\[\[?([^\]]+)\]\]?\s*(?:#.*)?$/.exec(line);
    if (header?.[1] !== undefined) inLints = header[1].trim().startsWith('workspace.lints');
    if (inLints) out.push(line);
  }
  while (out.at(-1) === '') out.pop();
  return out;
}

/** First differing line (1-based, within the compared text), or `null`. */
export function firstDifference(a: readonly string[], b: readonly string[]): number | null {
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i += 1) if (a[i] !== b[i]) return i + 1;
  return null;
}

function normalized(text: string): string[] {
  const lines = text.split('\n').map((l) => l.trimEnd());
  while (lines.at(-1) === '') lines.pop();
  return lines;
}

function main(): number {
  const read = (path: string) => readFileSync(join(repoRoot, path), 'utf8');
  const problems: string[] = [];

  const server = lintTables(read('server/Cargo.toml'));
  const shell = lintTables(read('operator-app/src-tauri/Cargo.toml'));
  if (server.length === 0) problems.push('server/Cargo.toml has no [workspace.lints] tables');
  const lintDiff = firstDifference(server, shell);
  if (lintDiff !== null) {
    problems.push(
      `[workspace.lints] differs at line ${String(lintDiff)} of the section:\n` +
        `  server:    ${server[lintDiff - 1] ?? '<missing>'}\n` +
        `  src-tauri: ${shell[lintDiff - 1] ?? '<missing>'}`,
    );
  }

  const clippyDiff = firstDifference(
    normalized(read('server/clippy.toml')),
    normalized(read('operator-app/src-tauri/clippy.toml')),
  );
  if (clippyDiff !== null) problems.push(`clippy.toml differs at line ${String(clippyDiff)}`);

  if (problems.length > 0) {
    console.error(problems.join('\n'));
    console.error('\nCopy the server tables into operator-app/src-tauri verbatim.');
    return 1;
  }
  console.log(`lint tables in sync (${String(server.length)} lines, clippy.toml identical)`);
  return 0;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  process.exitCode = main();
}
