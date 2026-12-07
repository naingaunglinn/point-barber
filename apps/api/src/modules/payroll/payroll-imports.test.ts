import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

// add-payroll-runs task 3.1 — "No cycle" (spec "The inputs of other modules come through registered ports" ·
// ADR-001 rule 1 · design D1): `sales`, `scheduling` and `cash-closing` import `payroll`, so no file of `payroll`
// imports them; they register their ports in `PayrollInputRegistry` instead.
const root = dirname(fileURLToPath(import.meta.url));

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [path] : [];
  });
}

describe('payroll never imports sales, scheduling or cash-closing', () => {
  it('no source file of the module imports one of them', () => {
    const offenders = sources(root).filter((file) =>
      /from\s+['"](?:\.\.\/)+(?:sales|scheduling|cash-closing)(?:\/|['"])/.test(
        readFileSync(file, 'utf8'),
      ),
    );
    expect(offenders).toStrictEqual([]);
  });

  it('the check sees the module: it reads the port file', () => {
    expect(sources(root).some((file) => file.endsWith('payroll-input-ports.ts'))).toBe(true);
  });
});
