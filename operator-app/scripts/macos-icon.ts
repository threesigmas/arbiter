/**
 * Regenerate src-tauri/icons/icon.icns with the macOS icon grid margin.
 *
 * `pnpm tauri icon` scales the source to the full canvas. The brand icon is
 * full-bleed, so on macOS it rendered larger than every other Dock icon: Apple's
 * grid puts the icon body in an 824x824 box centred on a 1024x1024 canvas. This
 * script places the unmodified brand PNG into that box (scaled, never redrawn)
 * and lets the Tauri CLI build the .icns from it. Only icon.icns is replaced;
 * the other platforms keep the full-bleed icons.
 *
 *   pnpm icons:macos
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const appRoot = resolve(dirname(new URL(import.meta.url).pathname), '..');
const source = join(appRoot, 'src', 'brand', 'icon', 'app-icon-1024.png');
const target = join(appRoot, 'src-tauri', 'icons', 'icon.icns');

const CANVAS = 1024;
const BODY = 824;
const offset = (CANVAS - BODY) / 2;

const work = mkdtempSync(join(tmpdir(), 'arbiter-macos-icon-'));
try {
  const png = readFileSync(source).toString('base64');
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${String(CANVAS)}" height="${String(CANVAS)}" ` +
    `viewBox="0 0 ${String(CANVAS)} ${String(CANVAS)}">` +
    `<image x="${String(offset)}" y="${String(offset)}" width="${String(BODY)}" height="${String(BODY)}" ` +
    `href="data:image/png;base64,${png}"/></svg>`;
  const wrapper = join(work, 'macos.svg');
  writeFileSync(wrapper, svg);

  const out = join(work, 'out');
  execFileSync('pnpm', ['tauri', 'icon', wrapper, '-o', out], { cwd: appRoot, stdio: 'ignore' });
  copyFileSync(join(out, 'icon.icns'), target);
  process.stdout.write(`wrote ${target}\n`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
