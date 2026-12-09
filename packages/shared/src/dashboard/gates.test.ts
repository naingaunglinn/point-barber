import { describe, expect, it } from 'vitest';

import { PERMISSIONS } from '../permissions/catalogue.js';
import {
  APPROVAL_TYPE_GATES,
  DASHBOARD_CARD_GATES,
  DASHBOARD_TILE_GATES,
  type DashboardGate,
  sameGate,
} from './gates.js';
import { APPROVAL_TYPE_KEYS, DASHBOARD_CARD_KEYS, DASHBOARD_TILE_KEYS } from './keys.js';

// add-dashboards task 1.3 — the D3 table test: every planned entry has the locked code, at the locked level, of
// design D2 (P8-RULE-16 · AD-DSH-04 · P8.DSH.04 · risk R2). The catalogue is `permissions.json`.
const level = (name: string): string | undefined =>
  PERMISSIONS.find((entry) => entry.code === name)?.level;

const all: [string, DashboardGate][] = [
  ...Object.entries(DASHBOARD_TILE_GATES),
  ...Object.entries(DASHBOARD_CARD_GATES),
  ...Object.entries(APPROVAL_TYPE_GATES),
];

describe('the planned gates', () => {
  it('cover every tile, card and approval type exactly once', () => {
    expect(Object.keys(DASHBOARD_TILE_GATES)).toStrictEqual([...DASHBOARD_TILE_KEYS]);
    expect(Object.keys(DASHBOARD_CARD_GATES)).toStrictEqual([...DASHBOARD_CARD_KEYS]);
    expect(Object.keys(APPROVAL_TYPE_GATES)).toStrictEqual([...APPROVAL_TYPE_KEYS]);
  });

  it.each(
    all.filter(
      (entry): entry is [string, { code: string; company: boolean }] => 'code' in entry[1],
    ),
  )(
    '%s uses a code that exists, and needs company scope exactly when its level is private or company',
    (_key, gate) => {
      expect(level(gate.code)).toBeDefined();
      expect(gate.company).toBe(level(gate.code) === 'private' || level(gate.code) === 'company');
    },
  );

  it('the view⁺ cards name a module that has a view code; only the jobs card needs company scope', () => {
    const modules = Object.entries(DASHBOARD_CARD_GATES).filter(([, gate]) => 'module' in gate);
    expect(modules.map(([key]) => key)).toStrictEqual([
      'open_visits',
      'days_not_closed',
      'transfers_in_transit',
      'low_stock',
      'negative_stock',
      'stock_counts_in_progress',
      'must_return_outstanding',
      'jobs_failing',
    ]);
    for (const [, gate] of modules) {
      if ('module' in gate) expect(level(`${gate.module}.view`)).toBeDefined();
    }
    expect(modules.filter(([, gate]) => gate.company).map(([key]) => key)).toStrictEqual([
      'jobs_failing',
    ]);
  });

  it('the report tiles use the report codes and the P&L tiles pnl.view (mixed)', () => {
    expect(DASHBOARD_TILE_GATES.revenue_today).toStrictEqual({
      code: 'report_sales.view',
      company: false,
    });
    expect(level('pnl.view')).toBe('mixed');
    expect(DASHBOARD_TILE_GATES.net_profit_month).toStrictEqual({
      code: 'pnl.view',
      company: false,
    });
  });

  it('the payroll card is private (company scope) and the approval types match their cards', () => {
    expect(DASHBOARD_CARD_GATES.payroll_unpaid).toStrictEqual({
      code: 'payroll.view',
      company: true,
    });
    expect(sameGate(APPROVAL_TYPE_GATES.leave, DASHBOARD_CARD_GATES.leave_pending)).toBe(true);
    expect(
      sameGate(APPROVAL_TYPE_GATES.purchase_posts, DASHBOARD_CARD_GATES.purchases_to_post),
    ).toBe(true);
  });
});

describe('sameGate', () => {
  it('compares code, module and company flag', () => {
    expect(sameGate({ code: 'a.view', company: false }, { code: 'a.view', company: false })).toBe(
      true,
    );
    expect(sameGate({ code: 'a.view', company: false }, { code: 'a.view', company: true })).toBe(
      false,
    );
    expect(sameGate({ code: 'a.view', company: false }, { module: 'a', company: false })).toBe(
      false,
    );
  });
});
