import { z } from 'zod';

import {
  type BranchSummary,
  type BranchesSetBody,
  type ServiceCreateBody,
  type ServiceDto,
  type ServiceUpdateBody,
  ServicePricingMode,
  ServiceStatus,
  branchesSetSchema,
  serviceCreateSchema,
  serviceUpdateSchema,
} from '@point/shared';

import { type GroupDraft, bodyOf, emptyGroup } from './options-form';

// add-service-catalogue — the service form's values and the bodies they become (P2.SVC.02 · P2.SVC.04 ·
// P2.SVC.06 · AD-FORM-03 / 04 · design D11). Every value is the text of its input; the body is checked by
// the API's own schema, so the form shows the messages the API would send, on the same member paths
// (`branches.0.duration_minutes`). An edit sends only the members whose input changed, and the stored
// `updated_at` as `expected_updated_at` (API-IDEM-04).

/** The Active / Inactive choice of a service (P2.SVC.04 `status`). */
export const STATE = { ACTIVE: 'active', INACTIVE: 'inactive' } as const;
type State = (typeof STATE)[keyof typeof STATE];

/** The Simple / Options choice of a service (P2.SVC.02 · P2.SVC.04 `pricing_mode`, add-option-services D5). */
export const PRICING = { SIMPLE: 'simple', OPTIONS: 'options' } as const;
export type Pricing = (typeof PRICING)[keyof typeof PRICING];

/** One branch of the Branches section: the Sold box and the duration as typed. */
export interface BranchRowValues {
  branch_id: string;
  sold: boolean;
  duration: string;
}

export interface ServiceFormValues {
  /** Undefined until a category is chosen, so the message reads "required". */
  category_id: string | undefined;
  name_mm: string;
  name_en: string;
  description_mm: string;
  description_en: string;
  buffer_minutes: string;
  status: State;
  show_on_website: boolean;
  public_description_mm: string;
  public_description_en: string;
  /** In the order of `GET /v1/branches`. */
  branches: BranchRowValues[];
  /** The pricing mode as chosen; a stored service shows its own mode. */
  pricing: Pricing;
  /** The groups of the create form when Options is chosen; a stored service keeps them on its Options tab. */
  groups: GroupDraft[];
}

/** The optional text members: blank → null (design D4 of the branch form, as here). */
const TEXT_MEMBERS = [
  'name_en',
  'description_mm',
  'description_en',
  'public_description_mm',
  'public_description_en',
] as const;

const blank = (text: string) => text.trim() === '';
const textOf = (value: string | null | undefined): string => value ?? '';

/** A whole-number input: blank → undefined (a missing member); anything that is not digits stays text. */
function numberOf(text: string): number | string | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return undefined;
  return /^-?\d+$/.test(trimmed) ? Number(trimmed) : trimmed;
}

/** The rows of the Branches section for a list of branches and the service's stored `branches[]`. */
export function branchRows(
  branches: readonly Pick<BranchSummary, 'id'>[],
  stored: ServiceDto['branches'] = [],
): BranchRowValues[] {
  return branches.map(({ id }) => {
    const row = stored.find((item) => item.branch_id === id);
    return {
      branch_id: id,
      sold: row?.sold ?? false,
      duration: row === undefined ? '' : String(row.duration_minutes),
    };
  });
}

/** A new service: every input empty, shown on the website (P2.SVC.02 default), nothing sold yet. */
export function emptyServiceValues(
  branches: readonly Pick<BranchSummary, 'id'>[],
): ServiceFormValues {
  return {
    category_id: undefined,
    name_mm: '',
    name_en: '',
    description_mm: '',
    description_en: '',
    buffer_minutes: '0',
    status: STATE.ACTIVE,
    show_on_website: true,
    public_description_mm: '',
    public_description_en: '',
    branches: branchRows(branches),
    pricing: PRICING.SIMPLE,
    groups: [],
  };
}

/** The inputs of a stored service. */
export function serviceValues(
  service: ServiceDto,
  branches: readonly Pick<BranchSummary, 'id'>[],
): ServiceFormValues {
  return {
    category_id: service.category_id,
    name_mm: service.name_mm,
    name_en: textOf(service.name_en),
    description_mm: textOf(service.description_mm),
    description_en: textOf(service.description_en),
    buffer_minutes: String(service.buffer_minutes),
    status: service.status === ServiceStatus.INACTIVE ? STATE.INACTIVE : STATE.ACTIVE,
    show_on_website: service.show_on_website,
    public_description_mm: textOf(service.public_description_mm),
    public_description_en: textOf(service.public_description_en),
    branches: branchRows(branches, service.branches),
    pricing: service.pricing_mode === ServicePricingMode.OPTIONS ? PRICING.OPTIONS : PRICING.SIMPLE,
    groups: [],
  };
}

/** Choosing Options on the create form starts with one empty group; going back to Simple keeps what was typed. */
export function withPricing(
  values: ServiceFormValues,
  pricing: Pricing,
): Partial<ServiceFormValues> {
  return pricing === PRICING.OPTIONS && values.groups.length === 0
    ? { pricing, groups: [emptyGroup()] }
    : { pricing };
}

/**
 * P2.SVC.02: the category, the name, the filled members, and a row for every ticked branch. With Options
 * the groups go in the same request as `options`; without any the API answers 422 `options_required`.
 */
export function createBody(values: ServiceFormValues): Record<string, unknown> {
  const options = values.pricing === PRICING.OPTIONS;
  const body: Record<string, unknown> = {
    category_id: values.category_id,
    name_mm: values.name_mm,
    pricing_mode: options ? ServicePricingMode.OPTIONS : ServicePricingMode.SIMPLE,
  };
  if (options && values.groups.length > 0) body.options = bodyOf(values.groups);
  for (const key of TEXT_MEMBERS) if (!blank(values[key])) body[key] = values[key];
  const buffer = numberOf(values.buffer_minutes);
  if (buffer !== undefined) body.buffer_minutes = buffer;
  const sold = values.branches.filter((row) => row.sold);
  if (sold.length > 0) {
    body.branches = sold.map((row) => ({
      branch_id: row.branch_id,
      sold: true,
      duration_minutes: numberOf(row.duration),
    }));
  }
  return body;
}

/** The create form's schema: the inputs → the body → `serviceCreateSchema`. */
export const createFormSchema: z.ZodType<ServiceCreateBody, ServiceFormValues> = z
  .custom<ServiceFormValues>()
  .transform((values): unknown => createBody(values))
  .pipe(serviceCreateSchema);

/** The members of the Details tab. */
const DETAIL_TEXT = ['name_en', 'description_mm', 'description_en'] as const;
/** The members of the Website tab. */
const WEBSITE_TEXT = ['public_description_mm', 'public_description_en'] as const;

/**
 * P2.SVC.04 from the Details tab: the changed members — a cleared optional input is `null` — and the
 * stored `updated_at` as `expected_updated_at`.
 */
export function detailsBody(
  values: ServiceFormValues,
  stored: ServiceFormValues,
  expectedUpdatedAt: string,
): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (values.category_id !== stored.category_id) body.category_id = values.category_id;
  if (values.name_mm !== stored.name_mm) body.name_mm = values.name_mm;
  for (const key of DETAIL_TEXT) {
    if (values[key] !== stored[key]) body[key] = blank(values[key]) ? null : values[key];
  }
  if (values.buffer_minutes !== stored.buffer_minutes) {
    body.buffer_minutes = numberOf(values.buffer_minutes);
  }
  if (values.status !== stored.status) {
    body.status = values.status === STATE.ACTIVE ? ServiceStatus.ACTIVE : ServiceStatus.INACTIVE;
  }
  // Only Options → Simple goes through here; Simple → Options is the save of the Options tab (D5).
  if (values.pricing !== stored.pricing && values.pricing === PRICING.SIMPLE) {
    body.pricing_mode = ServicePricingMode.SIMPLE;
  }
  body.expected_updated_at = expectedUpdatedAt;
  return body;
}

/** P2.SVC.04 from the Website tab: the switch and the two public texts, when they changed. */
export function websiteBody(
  values: ServiceFormValues,
  stored: ServiceFormValues,
  expectedUpdatedAt: string,
): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (values.show_on_website !== stored.show_on_website) {
    body.show_on_website = values.show_on_website;
  }
  for (const key of WEBSITE_TEXT) {
    if (values[key] !== stored[key]) body[key] = blank(values[key]) ? null : values[key];
  }
  body.expected_updated_at = expectedUpdatedAt;
  return body;
}

/** The Details tab's schema for one stored service: the changed members → `serviceUpdateSchema`. */
export function detailsFormSchema(
  stored: ServiceFormValues,
  expectedUpdatedAt: string,
): z.ZodType<ServiceUpdateBody, ServiceFormValues> {
  return z
    .custom<ServiceFormValues>()
    .transform((values): unknown => detailsBody(values, stored, expectedUpdatedAt))
    .pipe(serviceUpdateSchema);
}

/** The Website tab's schema for one stored service. */
export function websiteFormSchema(
  stored: ServiceFormValues,
  expectedUpdatedAt: string,
): z.ZodType<ServiceUpdateBody, ServiceFormValues> {
  return z
    .custom<ServiceFormValues>()
    .transform((values): unknown => websiteBody(values, stored, expectedUpdatedAt))
    .pipe(serviceUpdateSchema);
}

/** Whether a branch row differs from the stored one: the Sold box, or the duration of a row that exists. */
export function rowChanged(row: BranchRowValues, stored: BranchRowValues | undefined): boolean {
  if (stored === undefined) return row.sold;
  if (row.sold !== stored.sold) return true;
  return (stored.sold || stored.duration !== '') && row.duration !== stored.duration;
}

/**
 * The rows of the Branches tab to send: those the caller may change (`editable`) whose input differs from
 * the stored row. P2.SVC.06 leaves the other branches untouched.
 */
export function changedRows(
  rows: readonly BranchRowValues[],
  stored: readonly BranchRowValues[],
  editable: (branchId: string) => boolean,
): BranchRowValues[] {
  return rows.filter(
    (row) =>
      editable(row.branch_id) &&
      rowChanged(
        row,
        stored.find((item) => item.branch_id === row.branch_id),
      ),
  );
}

/** P2.SVC.06: the changed rows only. */
export function branchesBody(
  values: ServiceFormValues,
  stored: ServiceFormValues,
  editable: (branchId: string) => boolean,
): Record<string, unknown> {
  return {
    items: changedRows(values.branches, stored.branches, editable).map((row) => ({
      branch_id: row.branch_id,
      sold: row.sold,
      duration_minutes: numberOf(row.duration),
    })),
  };
}

/** The Branches tab's schema: the changed rows → `branchesSetSchema` (error paths `items.<n>.…`). */
export function branchesFormSchema(
  stored: ServiceFormValues,
  editable: (branchId: string) => boolean,
): z.ZodType<BranchesSetBody, ServiceFormValues> {
  return z
    .custom<ServiceFormValues>()
    .transform((values): unknown => branchesBody(values, stored, editable))
    .pipe(branchesSetSchema);
}

/** The position of a row among the rows `changedRows` sends: the `n` of its error path `items.<n>`. */
export function itemIndexOf(
  rows: readonly BranchRowValues[],
  stored: readonly BranchRowValues[],
  editable: (branchId: string) => boolean,
  branchId: string,
): number {
  return changedRows(rows, stored, editable).findIndex((row) => row.branch_id === branchId);
}
