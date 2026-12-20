/**
 * Fail on raw colour literals under src/ (hex, rgb(), hsl(), oklch(), …).
 *
 * Colours come from the brand tokens only: Tailwind utilities mapped in
 * src/styles/app.css (`bg-surface`, `text-down`, …) or `var(--token)`.
 * Exempt: the brand assets (src/brand/**) and generated bindings.
 *
 *   pnpm lint:hex
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

const appRoot = resolve(dirname(new URL(import.meta.url).pathname), '..');
const srcRoot = join(appRoot, 'src');

const EXEMPT = [join(srcRoot, 'brand') + sep, join(srcRoot, 'bindings.ts')];
const EXTENSIONS = /\.(?:ts|tsx|js|jsx|mjs|css|html|svg|json|md)$/;

// `#abc`, `#abcd`, `#aabbcc`, `#aabbccdd` not preceded by a word char or `&`
// (HTML entities like `&#123;`) and not followed by more hex/word chars.
const HEX = /(?<![\w&])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi;
const COLOR_FN = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(\s*[\d.]/gi;

function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (EXEMPT.some((e) => path === e || path.startsWith(e) || path + sep === e)) continue;
    if (entry.isDirectory()) yield* walk(path);
    else if (EXTENSIONS.test(entry.name)) yield path;
  }
}

const problems: string[] = [];
for (const file of walk(srcRoot)) {
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    for (const re of [HEX, COLOR_FN]) {
      re.lastIndex = 0;
      for (const m of line.matchAll(re)) {
        problems.push(`${relative(appRoot, file)}:${String(i + 1)}:${String(m.index + 1)}  raw colour "${m[0]}"`);
      }
    }
  });
}

if (problems.length > 0) {
  console.error(problems.join('\n'));
  console.error(
    `\n${String(problems.length)} raw colour literal(s). Use a brand token (Tailwind utility or var(--token)) instead.`,
  );
  process.exit(1);
}
console.log('lint:hex: no raw colour literals under src/');
