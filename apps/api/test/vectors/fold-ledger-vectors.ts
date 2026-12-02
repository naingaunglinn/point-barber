import { SaleAdjustmentType, SaleItemLineType } from '@point/shared';

import type {
  FoldedLedger,
  LedgerRow,
  StoredItem,
  StoredPayment,
} from '../../src/modules/sales/effective/fold-ledger.js';

// add-sale-adjustments task 1.6 — the shared test vector of `foldLedger` (design D5). A consumer that
// reads the ledger in SQL (add-daily-closing row 44, the commission rows 49 / 53, the reports row 66)
// builds the same rows, runs its query and expects the same `expected`; the cases are the scenario
// numbers of the refunds spec ("EffectiveSale reads the sale after its ledger"). Test data only.

export const CASH = '00000000-0000-4000-8000-0000000000c1';
export const KBZPAY = '00000000-0000-4000-8000-0000000000c2';
export const WAVE = '00000000-0000-4000-8000-0000000000c3';
export const KO_MIN = '00000000-0000-4000-8000-0000000000e1';
export const KO_AUNG = '00000000-0000-4000-8000-0000000000e2';
/** SB — Cash 5,000 and the KBZPay 6,000 of Ko Min. */
export const SB_CASH_PAYMENT = '00000000-0000-4000-8000-0000000000a1';
export const SB_KBZ_PAYMENT = '00000000-0000-4000-8000-0000000000a2';
/** SA — the Shave line of Ko Aung; SG — the transport fee line, which has no performer. */
export const SA_SHAVE = '00000000-0000-4000-8000-0000000000b1';
export const SG_TRANSPORT_FEE = '00000000-0000-4000-8000-0000000000b2';

export interface FoldVector {
  readonly name: string;
  readonly stored: {
    readonly payments: readonly StoredPayment[];
    readonly items: readonly StoredItem[];
  };
  readonly rows: readonly LedgerRow[];
  readonly expected: FoldedLedger;
}

const SB_PAYMENTS: StoredPayment[] = [
  { id: SB_CASH_PAYMENT, payment_method_id: CASH, collected_by_employee_id: KO_MIN },
  { id: SB_KBZ_PAYMENT, payment_method_id: KBZPAY, collected_by_employee_id: KO_MIN },
];
const ITEMS: StoredItem[] = [
  { id: SA_SHAVE, line_type: SaleItemLineType.SERVICE, performed_by_employee_id: KO_AUNG },
  {
    id: SG_TRANSPORT_FEE,
    line_type: SaleItemLineType.TRANSPORT_FEE,
    performed_by_employee_id: null,
  },
];

const at = (time: string) => new Date(`2026-10-05T${time}+06:30`);

function row(id: number, type: number, when: string, members: Partial<LedgerRow>): LedgerRow {
  return {
    id: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
    adjustment_type: type,
    payment_id: null,
    sale_item_id: null,
    new_payment_method_id: null,
    new_employee_id: null,
    adjusted_at: at(when),
    ...members,
  };
}

const method = (id: number, to: string, when: string, payment = SB_KBZ_PAYMENT) =>
  row(id, SaleAdjustmentType.PAYMENT_METHOD, when, {
    payment_id: payment,
    new_payment_method_id: to,
  });

const effective = (
  methodOfKbz: string,
  collectorOfKbz: string = KO_MIN,
  performerOfShave: string | null = KO_AUNG,
): FoldedLedger => ({
  payments: [
    { payment_id: SB_CASH_PAYMENT, payment_method_id: CASH, collected_by_employee_id: KO_MIN },
    {
      payment_id: SB_KBZ_PAYMENT,
      payment_method_id: methodOfKbz,
      collected_by_employee_id: collectorOfKbz,
    },
  ],
  items: [
    { sale_item_id: SA_SHAVE, performed_by_employee_id: performerOfShave },
    { sale_item_id: SG_TRANSPORT_FEE, performed_by_employee_id: null },
  ],
});

export const FOLD_LEDGER_VECTORS: readonly FoldVector[] = [
  {
    name: 'no row — every effective value is the stored one',
    stored: { payments: SB_PAYMENTS, items: ITEMS },
    rows: [],
    expected: effective(KBZPAY),
  },
  {
    name: 'KBZPay to CASH, then WAVE, then KBZPAY — three rows, the latest wins',
    stored: { payments: SB_PAYMENTS, items: ITEMS },
    rows: [method(1, CASH, '15:15:00'), method(2, WAVE, '15:20:00'), method(3, KBZPAY, '16:00:00')],
    expected: effective(KBZPAY),
  },
  {
    name: 'KBZPay to CASH, then WAVE — the stored method is still KBZPAY, the effective one WAVE',
    stored: { payments: SB_PAYMENTS, items: ITEMS },
    rows: [method(1, CASH, '15:15:00'), method(2, WAVE, '15:20:00')],
    expected: effective(WAVE),
  },
  {
    name: 'rows given newest first are folded oldest first',
    stored: { payments: SB_PAYMENTS, items: ITEMS },
    rows: [method(2, WAVE, '15:20:00'), method(1, CASH, '15:15:00')],
    expected: effective(WAVE),
  },
  {
    name: 'equal adjusted_at — the greater id wins (the WAVE row, id 9)',
    stored: { payments: SB_PAYMENTS, items: ITEMS },
    rows: [method(9, WAVE, '15:15:00'), method(5, CASH, '15:15:00')],
    expected: effective(WAVE),
  },
  {
    name: 'equal adjusted_at — the greater id wins (the CASH row, id 9)',
    stored: { payments: SB_PAYMENTS, items: ITEMS },
    rows: [method(5, WAVE, '15:15:00'), method(9, CASH, '15:15:00')],
    expected: effective(CASH),
  },
  {
    name: 'a type 3 row moves the collector and leaves the method',
    stored: { payments: SB_PAYMENTS, items: ITEMS },
    rows: [
      row(1, SaleAdjustmentType.COLLECTED_BY, '15:15:00', {
        payment_id: SB_KBZ_PAYMENT,
        new_employee_id: KO_AUNG,
      }),
    ],
    expected: effective(KBZPAY, KO_AUNG),
  },
  {
    name: 'a type 2 row for a SERVICE line moves its performer',
    stored: { payments: SB_PAYMENTS, items: ITEMS },
    rows: [
      row(1, SaleAdjustmentType.PERFORMER, '15:15:00', {
        sale_item_id: SA_SHAVE,
        new_employee_id: KO_MIN,
      }),
    ],
    expected: effective(KBZPAY, KO_MIN, KO_MIN),
  },
  {
    name: 'a type 2 row for a transport fee line changes nothing (no performer)',
    stored: { payments: SB_PAYMENTS, items: ITEMS },
    rows: [
      row(1, SaleAdjustmentType.PERFORMER, '15:15:00', {
        sale_item_id: SG_TRANSPORT_FEE,
        new_employee_id: KO_MIN,
      }),
    ],
    expected: effective(KBZPAY),
  },
  {
    name: 'a type 9 note changes nothing',
    stored: { payments: SB_PAYMENTS, items: ITEMS },
    rows: [row(1, SaleAdjustmentType.OTHER, '15:15:00', {})],
    expected: effective(KBZPAY),
  },
  {
    name: 'a row of a payment that is not on the sale is ignored',
    stored: { payments: SB_PAYMENTS, items: ITEMS },
    rows: [
      method(1, WAVE, '15:15:00', '00000000-0000-4000-8000-0000000000ff'),
      method(2, CASH, '15:20:00', SB_CASH_PAYMENT),
    ],
    expected: effective(KBZPAY),
  },
];
