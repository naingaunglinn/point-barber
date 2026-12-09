import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

// add-commission-estimate task 1.9 — "Commission figures of one barber reach that barber only…" ("Only the named
// importers", AD-PERM-05 · ADR-012 · P5-RULE-18): `Commission.estimate` takes any employee id and has no gate inside,
// so the files that import it are listed here; a later change that needs one adds itself to the list, in review.
const api = fileURLToPath(new URL('../../../', import.meta.url));

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return entry.name.endsWith('.ts') && !/\.(?:int\.)?test\.ts$/.test(entry.name) ? [path] : [];
  });
}

const root = join(api, 'modules');
/** The source files outside `commission/` that import the name `Commission` (not `CommissionX`) from the module. */
const importersOf = (name: string): string[] =>
  sources(root)
    .filter((file) => !relative(root, file).startsWith('commission/'))
    .filter((file) => {
      const text = readFileSync(file, 'utf8');
      const imports = text.matchAll(
        /import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*['"][^'"]*commission\/index\.js['"]/g,
      );
      return [...imports].some((match) =>
        (match[1] ?? '')
          .split(',')
          .some((member) => member.trim().replace(/^type\s+/, '') === name),
      );
    })
    .map((file) => relative(root, file))
    .sort();

describe('add-commission-estimate · who may import Commission.estimate', () => {
  it('only the sale estimate step imports it', () => {
    expect(importersOf('Commission')).toStrictEqual([
      'sales/commission/sale-commission-estimate.ts',
    ]);
  });

  it('the gate is imported by the sale estimate step only, beside the route and Earnings inside commission', () => {
    expect(importersOf('OwnEarningsGate')).toStrictEqual([
      'sales/commission/sale-commission-estimate.ts',
    ]);
  });

  it('Earnings (mine and forDashboard) has no importer yet; the My day service of add-dashboards (#55) adds itself', () => {
    expect(importersOf('Earnings')).toStrictEqual([]);
  });

  it('Earnings (mine and forDashboard) has no importer yet; the My day service of add-dashboards (#55) adds itself', () => {
    expect(importersOf('Earnings')).toStrictEqual([]);
  });

  it('the check sees the module: the commission index exports the name', () => {
    expect(readFileSync(join(root, 'commission/index.ts'), 'utf8')).toMatch(/\bCommission\b/);
  });
});
