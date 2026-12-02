import { isoWeekdayOf, plusDays } from '@point/shared';

import {
  CLOSING_MINUTE,
  DAY_JITTER,
  OPENING_MINUTE,
  POMADE_PRICE,
  RATIO,
  SALES_PER_BRANCH_DAY,
  SERVICE_PRICES,
  SUNDAY_FACTOR,
} from './constants.js';
import type { Prng } from './prng.js';

// The day plan of one branch (add-reports-sales task 2.1 · design D15): how many sales, and for each the lines,
// the people, the payments and the follow-ups (a refund, a correction, a rejected request). Pure — a plan is a
// function of the seed and the date only; the writer turns it into rows.

export type BranchKey = 'B1' | 'B2' | 'B3';
export type PersonKey = 'E001' | 'E002' | 'E003' | 'E004' | 'E005' | 'E006' | 'E007';
export type ServiceKey = (typeof SERVICE_PRICES)[number]['key'];

/** The fixture staff of each branch (spec-fixtures §2): who performs, and who else may collect or record. */
export const BRANCH_STAFF: Readonly<
  Record<
    BranchKey,
    { readonly barbers: readonly PersonKey[]; readonly others: readonly PersonKey[] }
  >
> = {
  B1: { barbers: ['E006'], others: ['E003', 'E001'] },
  B2: { barbers: ['E007'], others: ['E001'] },
  B3: { barbers: ['E004', 'E005'], others: ['E002', 'E001'] },
};
export const BRANCH_KEYS: readonly BranchKey[] = ['B1', 'B2', 'B3'];

export interface LinePlan {
  readonly kind: 'service' | 'product';
  readonly service: ServiceKey | null;
  readonly price: number;
  readonly discount: number;
}

export interface PaymentPlan {
  readonly method: 'CASH' | 'KBZPAY';
  readonly amount: number;
  readonly collector: PersonKey;
  readonly verified: boolean;
}

export interface SalePlan {
  readonly branch: BranchKey;
  readonly date: string;
  /** Minutes after midnight MMT at which the sale finished. */
  readonly minute: number;
  readonly performer: PersonKey | null;
  readonly recordedBy: PersonKey | null;
  readonly late: boolean;
  readonly customer: number | null;
  readonly coded: boolean;
  readonly lines: readonly LinePlan[];
  readonly payments: readonly PaymentPlan[];
  readonly refundAfterDays: number | null;
  readonly adjustment: 1 | 2 | 3 | 9 | null;
  readonly rejectedRequest: boolean;
}

/** The sales of one branch on one day, in the order they finish. */
export function planBranchDay(
  prng: Prng,
  branch: BranchKey,
  date: string,
  lastDate: string,
  customers: number,
): SalePlan[] {
  const weekday = isoWeekdayOf(date) === 7 ? SUNDAY_FACTOR : 1;
  const jitter = 1 + (prng.next() * 2 - 1) * DAY_JITTER;
  const count = Math.round(SALES_PER_BRANCH_DAY * weekday * jitter);
  const staff = BRANCH_STAFF[branch];
  const minutes = Array.from(
    { length: count },
    () => OPENING_MINUTE + 30 + prng.int(CLOSING_MINUTE - OPENING_MINUTE - 30),
  ).sort((a, b) => a - b);
  return minutes.map((minute): SalePlan => {
    const productOnly = prng.chance(RATIO.productOnly);
    const performer = productOnly ? null : prng.pick(staff.barbers);
    const coded = !productOnly && prng.chance(RATIO.codeUse);
    const lines: LinePlan[] = productOnly
      ? [{ kind: 'product', service: null, price: POMADE_PRICE, discount: 0 }]
      : Array.from({ length: 1 + prng.int(3) }, () => {
          const price = prng.pick(SERVICE_PRICES);
          return {
            kind: 'service',
            service: price.key,
            price: price.price,
            discount: coded ? Math.round(price.price / 10) : 0,
          };
        });
    const total = lines.reduce((sum, line) => sum + line.price - line.discount, 0);
    const split = total >= 2 && prng.chance(RATIO.secondPayment);
    const pays = split ? [Math.floor(total / 2), total - Math.floor(total / 2)] : [total];
    const payments = pays.map((amount): PaymentPlan => {
      const method = prng.chance(RATIO.kbzpay) ? 'KBZPAY' : 'CASH';
      return {
        method,
        amount,
        collector:
          performer === null || prng.chance(RATIO.otherCollector)
            ? prng.pick(staff.others)
            : performer,
        verified: method === 'KBZPAY' && prng.chance(RATIO.kbzpayVerified),
      };
    });
    const refundDays = 1 + prng.int(3);
    const refund =
      !productOnly && prng.chance(RATIO.refund) && plusDays(date, refundDays) <= lastDate;
    const roll = prng.next();
    return {
      branch,
      date,
      minute,
      performer,
      recordedBy:
        performer !== null && prng.chance(RATIO.proxyRecorded)
          ? prng.pick(staff.others)
          : performer,
      late: !productOnly && prng.chance(RATIO.lateEntry),
      customer: !productOnly && prng.chance(RATIO.identified) ? prng.int(customers) : null,
      coded,
      lines,
      payments,
      refundAfterDays: refund ? refundDays : null,
      adjustment:
        roll < 0.01 ? 1 : roll < 0.02 ? 2 : roll < 0.03 ? 3 : roll < RATIO.adjustment ? 9 : null,
      rejectedRequest: !productOnly && !coded && prng.chance(RATIO.rejectedRequest),
    };
  });
}

/** The money rows of a sale: the sale, its lines and payments, a refund with its item, a correction. */
export function moneyRowsOf(sale: SalePlan): number {
  return (
    1 +
    sale.lines.length +
    sale.payments.length +
    (sale.refundAfterDays === null ? 0 : 2) +
    (sale.adjustment === null ? 0 : 1)
  );
}
