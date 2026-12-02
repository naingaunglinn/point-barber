import {
  CashOutAccountingType as Type,
  CashOutReasonStatus,
  CashOutReasonSystemCode,
  ReceivableKind,
} from '@point/shared';
import { describe, expect, it } from 'vitest';

import { CASH_OUT_REASON_PRESETS, planCashOutReasonSeed } from './cash-out-reason-presets.js';

// add-finance-master-lists task 1.6 — the reason planner of design D3 step 2, written before the seed
// step: spec "A fresh company starts with the eleven cash-out reasons and their categories" (D-FIN-08 ·
// D-SVC-06 · P7-RULE-13). The writes: finance-seed.int.test.ts.

describe('planCashOutReasonSeed', () => {
  it('no reason → the eleven, sort_order 1 – 11, all ACTIVE', () => {
    const rows = planCashOutReasonSeed({ rows: 0 });
    expect(rows).toHaveLength(11);
    expect(rows.map((r) => r.sort_order)).toStrictEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(rows.every((r) => r.status === CashOutReasonStatus.ACTIVE)).toBe(true);
  });

  it('each reason has its type, category key and kind', () => {
    const rows = planCashOutReasonSeed({ rows: 0 });
    expect(
      rows.map((r) => [r.name_en, r.accounting_type, r.category, r.receivable_kind]),
    ).toStrictEqual([
      ['Staff meal', Type.EXPENSE, 'STAFF_MEALS', null],
      ['Electricity', Type.EXPENSE, 'ELECTRICITY', null],
      ['Supplier — non-stock bills', Type.EXPENSE, 'SUPPLIES_SERVICES', null],
      ['Home-service transport', Type.EXPENSE, 'TRANSPORT', null],
      ['Salary advance', Type.EMPLOYEE_BALANCE, null, ReceivableKind.SALARY_ADVANCE],
      ['Staff loan', Type.EMPLOYEE_BALANCE, null, ReceivableKind.STAFF_LOAN],
      ['Bank deposit', Type.CASH_MOVEMENT, null, null],
      [
        'Temporary withdrawal — to be returned (owner / staff)',
        Type.MUST_RETURN,
        'UNRETURNED_WITHDRAWALS',
        null,
      ],
      ['Takings to owner / bank', Type.CASH_MOVEMENT, null, null],
      ['Stock purchase payment — recorded in Stock', Type.CASH_MOVEMENT, null, null],
      ['Salary payment — recorded in Payroll', Type.CASH_MOVEMENT, null, null],
    ]);
  });

  it('④ is named "Home service ကားခ" and is the only system row (system_code 1)', () => {
    const rows = planCashOutReasonSeed({ rows: 0 });
    expect(rows[3]?.name_mm).toBe('Home service ကားခ');
    expect(rows.filter((r) => r.system_code !== null).map((r) => r.sort_order)).toStrictEqual([4]);
    expect(rows[3]?.system_code).toBe(CashOutReasonSystemCode.HOME_SERVICE_TRANSPORT);
  });

  it('the Myanmar names a source gives; English in both columns where none is given', () => {
    const names = CASH_OUT_REASON_PRESETS.map((r) => r.name_mm);
    expect(names.slice(0, 2)).toStrictEqual(['ဝန်ထမ်း ထမင်း', 'မီးဖိုး']);
    expect(names.slice(4, 8)).toStrictEqual([
      'လစာ ကြိုထုတ်',
      'ဝန်ထမ်း ချေးငွေ',
      'ဘဏ်သွင်း',
      'ယာယီ ယူငွေ — ပြန်ထည့်ရန်',
    ]);
    expect(CASH_OUT_REASON_PRESETS[2]?.name_mm).toBe(CASH_OUT_REASON_PRESETS[2]?.name_en);
  });

  it('every type fits its fields (DB cash_out_reasons_type_fields_chk)', () => {
    for (const r of CASH_OUT_REASON_PRESETS) {
      const withCategory =
        r.accounting_type === Type.EXPENSE || r.accounting_type === Type.MUST_RETURN;
      expect(r.category !== null).toBe(withCategory);
      expect(r.receivable_kind !== null).toBe(r.accounting_type === Type.EMPLOYEE_BALANCE);
    }
  });

  it('a company that already holds a reason, archived or not → nothing', () => {
    expect(planCashOutReasonSeed({ rows: 1 })).toStrictEqual([]);
    expect(planCashOutReasonSeed({ rows: 11 })).toStrictEqual([]);
  });
});
