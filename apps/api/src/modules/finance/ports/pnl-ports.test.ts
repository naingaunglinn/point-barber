import { describe, expect, it } from 'vitest';

import type { Tx } from '../../../common/database/transaction-runner.js';
import {
  CashClosingPnlRegistry,
  PayrollCoverageRegistry,
  SalesRevenueRegistry,
} from './pnl-ports.js';

// add-pnl task 1.9 — the empty defaults of the three ports (design D1): a P&L without its sales or closings reads fails
// at first use, never as a quiet zero; with no payroll implementation no month is covered ("Payroll is not built yet").
const db = {} as Tx;

describe('the P&L ports with nothing registered', () => {
  it('SalesRevenueReads and CashClosingPnlReads throw on first use', () => {
    expect(() => new SalesRevenueRegistry().reads).toThrow(/SalesRevenueReads/);
    expect(() => new CashClosingPnlRegistry().reads).toThrow(/CashClosingPnlReads/);
  });

  it('PayrollCoverage answers false for every month', async () => {
    const registry = new PayrollCoverageRegistry();
    expect(
      await registry.coverage.monthCovered(db, { first: '2026-09-01', last: '2026-09-30' }),
    ).toBe(false);
  });

  it('a registered implementation is the one used', async () => {
    const registry = new PayrollCoverageRegistry();
    registry.use({ monthCovered: () => Promise.resolve(true) });
    expect(
      await registry.coverage.monthCovered(db, { first: '2026-09-01', last: '2026-09-30' }),
    ).toBe(true);
    const sales = new SalesRevenueRegistry();
    const port = {
      figures: () => Promise.reject(new Error('x')),
      byMonth: () => Promise.resolve([]),
    };
    sales.use(port);
    expect(sales.reads).toBe(port);
  });
});
