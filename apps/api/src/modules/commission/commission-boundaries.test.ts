import 'reflect-metadata';

import { MODULE_METADATA } from '@nestjs/common/constants.js';
import { describe, expect, it } from 'vitest';

import { PayrollModule } from '../payroll/index.js';
import { SalesModule } from '../sales/index.js';
import { CommissionModule } from './index.js';

// add-commission-plans tasks 1.7 and 4.2 — ADR-001 rule 1 · CG-ARCH-01 · design D1: `sales` and `payroll`
// import `commission` to register their ports; `commission` imports neither, directly or through another
// module, so no import goes both ways. Read from the decorators' metadata: no database, no application start.

type Constructor = abstract new (...args: never[]) => unknown;

const importsOf = (module: Constructor): Constructor[] =>
  ((Reflect.getMetadata(MODULE_METADATA.IMPORTS, module) ?? []) as unknown[]).filter(
    (child): child is Constructor => typeof child === 'function',
  );

/** Every module reachable from `module` through imports, itself excluded. */
function reachable(module: Constructor, seen = new Set<Constructor>()): Set<Constructor> {
  for (const child of importsOf(module)) {
    if (seen.has(child)) continue;
    seen.add(child);
    reachable(child, seen);
  }
  return seen;
}

describe('add-commission-plans · commission module boundaries', () => {
  it('sales and payroll import commission, to register their ports', () => {
    expect(importsOf(SalesModule)).toContain(CommissionModule);
    expect(importsOf(PayrollModule)).toContain(CommissionModule);
  });

  it('commission reaches neither sales nor payroll', () => {
    const reach = reachable(CommissionModule);
    expect(reach.has(SalesModule)).toBe(false);
    expect(reach.has(PayrollModule)).toBe(false);
  });
});
