/**
 * Regenerate src-tauri/icons/icon.icns with the macOS icon grid margin.
 *
 * `pnpm tauri icon` scales the source to the full canvas. The app icon is
 * full-bleed, so on macOS it rendered larger than every other Dock icon: Apple's
 * grid puts the icon body in an 824x824 box centred on a 1024x1024 canvas. This
 * script places the unmodified icon source (src-tauri/icons/source/arbiter-icon.svg,
 * a 1024x1024 SVG) into that box, scaled as vectors, and lets the Tauri CLI build
 * the .icns from it. Only icon.icns is replaced; the other platforms keep the
 * full-bleed icons from `pnpm tauri icon src-tauri/icons/source/arbiter-icon.svg`.
 *
 *   pnpm icons:macos
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const appRoot = resolve(dirname(new URL(import.meta.url).pathname), '..');
const source = join(appRoot, 'src-tauri', 'icons', 'source', 'arbiter-icon.svg');
const target = join(appRoot, 'src-tauri', 'icons', 'icon.icns');

const CANVAS = 1024;
const BODY = 824;
const offset = (CANVAS - BODY) / 2;

const work = mkdtempSync(join(tmpdir(), 'arbiter-macos-icon-'));
try {
  // The source's own content, unchanged, inside a group that scales it into the box.
  const sourceSvg = readFileSync(source, 'utf8');
  const inner = /<svg\b[^>]*>([\s\S]*)<\/svg>\s*$/.exec(sourceSvg)?.[1];
  if (inner === undefined) throw new Error(`${source}: not an <svg> document`);
  if (!/viewBox="0 0 1024 1024"/.test(sourceSvg)) throw new Error(`${source}: expected a 1024x1024 viewBox`);
  const scale = BODY / CANVAS;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${String(CANVAS)}" height="${String(CANVAS)}" ` +
    `viewBox="0 0 ${String(CANVAS)} ${String(CANVAS)}">` +
    `<g transform="translate(${String(offset)} ${String(offset)}) scale(${String(scale)})">${inner}</g></svg>`;
  const wrapper = join(work, 'macos.svg');
  writeFileSync(wrapper, svg);

  const out = join(work, 'out');
  execFileSync('pnpm', ['tauri', 'icon', wrapper, '-o', out], { cwd: appRoot, stdio: 'ignore' });
  copyFileSync(join(out, 'icon.icns'), target);
  process.stdout.write(`wrote ${target}\n`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
