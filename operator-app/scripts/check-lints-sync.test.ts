import { describe, expect, it } from 'vitest';

import { firstDifference, lintTables } from './check-lints-sync.ts';

const manifest = `[workspace]
members = ["a"]

[workspace.lints.rust]
unsafe_code = "deny"

# restriction lints
[workspace.lints.clippy]
pedantic = { level = "warn", priority = -1 }

[profile.release]
lto = true
`;

describe('lintTables', () => {
  it('keeps only the workspace.lints tables, comments included', () => {
    expect(lintTables(manifest)).toEqual([
      '[workspace.lints.rust]',
      'unsafe_code = "deny"',
      '',
      '# restriction lints',
      '[workspace.lints.clippy]',
      'pedantic = { level = "warn", priority = -1 }',
    ]);
  });

  it('detects a changed level', () => {
    const changed = manifest.replace('"deny"', '"warn"');
    expect(firstDifference(lintTables(manifest), lintTables(changed))).toBe(2);
    expect(firstDifference(lintTables(manifest), lintTables(manifest))).toBeNull();
  });
});
