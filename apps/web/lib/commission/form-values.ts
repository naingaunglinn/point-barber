import {
  type CommissionPlan,
  type CommissionPlanCreate,
  type CommissionPlanStatus,
  type CommissionPlanUpdate,
  type Mmk,
  type TierInput,
  type TierViolation,
  CommissionPlanStatus as PlanStatus,
  formatMoney,
  moneyFromWire,
  moneyToWire,
  validateTiers,
} from '@point/shared';

// add-commission-plans — the plan form's values and the bodies they become (P5.COM.02 / 04 · AD-PAY-04 ·
// design D9). A tier row holds the end of its range and the rate as typed; its start is always the end of
// the row above (0 for the first), so the editor cannot make a gap or an overlap (AD-PAY-04: "continuous
// bar"). The rules are the API's own: `validateTiers` of `@point/shared`. Money is `Mmk` (`bigint`); a rate
// stays text until it is sent, so 12.50 and 12.505 are judged as typed, never as a float product.

export interface TierRow {
  /** End of the range in whole MMK; `null` = no limit. */
  to: Mmk | null;
  /** The rate in percent as typed ("12.5"). */
  rate: string;
}

export interface PlanFormValues {
  name_mm: string;
  name_en: string;
  description: string;
  status: CommissionPlanStatus;
  tiers: TierRow[];
}

/** A new plan: Active, one open tier from 0. */
export function emptyPlanValues(): PlanFormValues {
  return {
    name_mm: '',
    name_en: '',
    description: '',
    status: PlanStatus.ACTIVE,
    tiers: [{ to: null, rate: '' }],
  };
}

/** The inputs of a stored plan. */
export function planValues(plan: CommissionPlan): PlanFormValues {
  return {
    name_mm: plan.name_mm,
    name_en: plan.name_en ?? '',
    description: plan.description_mm ?? '',
    status: plan.status,
    tiers: [...plan.tiers]
      .sort((a, b) => a.tier_order - b.tier_order)
      .map((tier) => ({
        to: tier.to_amount === null ? null : moneyFromWire(tier.to_amount),
        rate: String(tier.rate_percent),
      })),
  };
}

/** The start of row `index`: 0 for the first, else the end of the row above (its own start while that is open). */
export function fromOf(rows: readonly TierRow[], index: number): Mmk {
  let from = 0n as Mmk;
  for (const row of rows.slice(0, index)) from = row.to ?? from;
  return from;
}

const RATE = /^\d+(\.\d+)?$/;

/** A rate cell that cannot be judged yet: blank is `required`, text that is no decimal is `invalid_type`. */
export function rateCodeOf(rate: string): 'required' | 'invalid_type' | null {
  if (rate.trim() === '') return 'required';
  return RATE.test(rate.trim()) ? null : 'invalid_type';
}

/** The tiers as `validateTiers` reads them; a rate not yet typed reads as 0, so the other rules still show. */
export function tierInputs(rows: readonly TierRow[]): TierInput[] {
  return rows.map((row, index) => ({
    from_amount: fromOf(rows, index),
    to_amount: row.to,
    rate_percent: rateCodeOf(row.rate) === null ? row.rate.trim() : '0',
  }));
}

/** The first rule the rows break (API reasons), or `null`; a blank or unreadable rate is judged by `rateCodeOf`. */
export function violationOf(rows: readonly TierRow[]): TierViolation | null {
  return rows.length === 0 ? null : validateTiers(tierInputs(rows));
}

/** The tiers as sent (whole-MMK JSON integers, the rate a number). */
export function tiersBody(rows: readonly TierRow[]): CommissionPlanCreate['tiers'] {
  return rows.map((row, index) => ({
    from_amount: moneyToWire(fromOf(rows, index)),
    to_amount: row.to === null ? null : moneyToWire(row.to),
    rate_percent: Number(row.rate.trim()),
  }));
}

const blank = (text: string) => text.trim() === '';

/** P5.COM.02: the names, the filled description and the tiers. */
export function createBody(values: PlanFormValues): CommissionPlanCreate {
  return {
    name_mm: values.name_mm,
    ...(blank(values.name_en) ? {} : { name_en: values.name_en }),
    ...(blank(values.description) ? {} : { description_mm: values.description }),
    tiers: tiersBody(values.tiers),
  };
}

/**
 * P5.COM.04: only the members whose input differs from the stored plan's (a cleared one is `null`), the tiers
 * only when they changed, and the stored `updated_at` as `expected_updated_at` (API-IDEM-04).
 */
export function updateBody(
  values: PlanFormValues,
  stored: PlanFormValues,
  expectedUpdatedAt: string,
): CommissionPlanUpdate {
  const body: CommissionPlanUpdate = { expected_updated_at: expectedUpdatedAt };
  if (values.name_mm !== stored.name_mm) body.name_mm = values.name_mm;
  if (values.name_en !== stored.name_en)
    body.name_en = blank(values.name_en) ? null : values.name_en;
  if (values.description !== stored.description) {
    body.description_mm = blank(values.description) ? null : values.description;
  }
  if (values.status !== stored.status) body.status = values.status;
  if (JSON.stringify(values.tiers, bigintText) !== JSON.stringify(stored.tiers, bigintText)) {
    body.tiers = tiersBody(values.tiers);
  }
  return body;
}

function bigintText(_key: string, value: unknown): unknown {
  return typeof value === 'bigint' ? value.toString() : value;
}

/** "0 – 2,250,000 Ks · 15 %" for each tier (the unit once, on the end of the range; no limit in words). */
export function tierSummary(
  tiers: CommissionPlan['tiers'],
  format: { readonly locale: 'my' | 'en'; readonly noLimit: string },
): string {
  const money = (amount: number, unit: boolean) =>
    formatMoney(moneyFromWire(amount), { locale: format.locale, profile: 'app', unit });
  return [...tiers]
    .sort((a, b) => a.tier_order - b.tier_order)
    .map((tier) => {
      const to = tier.to_amount === null ? format.noLimit : money(tier.to_amount, true);
      return `${money(tier.from_amount, false)} – ${to} · ${tier.rate_percent} %`;
    })
    .join('; ');
}

/** The rate of a row as shown: "15 %" ("–" while nothing is typed). */
export const rateText = (rate: string): string => `${rate.trim() === '' ? '–' : rate.trim()} %`;

/** The range of row `index` as shown: "0 – 2,250,000 Ks" (the unit once, on the end; no limit in words). */
export function rangeText(
  rows: readonly TierRow[],
  index: number,
  format: { readonly locale: 'my' | 'en'; readonly noLimit: string },
): string {
  const money = (amount: Mmk, unit: boolean) =>
    formatMoney(amount, { locale: format.locale, profile: 'app', unit });
  const { to } = rows[index] ?? { to: null };
  return `${money(fromOf(rows, index), false)} – ${to === null ? format.noLimit : money(to, true)}`;
}
