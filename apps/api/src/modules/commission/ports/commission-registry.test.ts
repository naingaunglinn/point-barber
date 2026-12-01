import { describe, expect, it } from 'vitest';

import type { AssignmentUsage, CommissionableSales, PayrollLockPort } from './commission-ports.js';
import { CommissionRegistry } from './commission-registry.js';

// add-commission-plans task 1.7 (design D1) — the registry holds the three ports; a missing one is a wiring
// error that throws at first use, not a silent empty answer.

const sales: CommissionableSales = { base: () => Promise.resolve(new Map()) };
const usage: AssignmentUsage = { usedIds: () => Promise.resolve(new Set()) };
const lock: PayrollLockPort = { assertOpenFrom: () => Promise.resolve() };

describe('CommissionRegistry', () => {
  it('names the module that has not registered when a port is missing', () => {
    const registry = new CommissionRegistry();
    expect(() => registry.sales).toThrow(
      'No CommissionableSales registered (SalesModule not loaded)',
    );
    expect(() => registry.usage).toThrow(
      'No AssignmentUsage registered (PayrollModule not loaded)',
    );
    expect(() => registry.payrollLock).toThrow(
      'No PayrollLockPort registered (PayrollModule not loaded)',
    );
  });

  it('returns each port once registered, and each is independent of the others', () => {
    const registry = new CommissionRegistry();
    registry.useSales(sales);
    expect(registry.sales).toBe(sales);
    expect(() => registry.usage).toThrow();
    registry.useUsage(usage);
    registry.useLock(lock);
    expect([registry.usage, registry.payrollLock]).toStrictEqual([usage, lock]);
  });
});
