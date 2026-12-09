import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type Mmk,
  type OptionGroupDto,
  type OptionsSetBody,
  type OptionsViewDto,
  ServicePricingMode,
  moneyToWire,
  optionLabel,
  todayMmt,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid, uuidV7 } from '../../../common/http/uuid-v7.js';
import {
  type GroupRow,
  type OpenPriceRow,
  OptionsRepository,
  type VariantRow,
} from '../repositories/options.repository.js';
import { BookingWarningReads } from '../bookings/booking-warning-reads.js';
import { bookingItem } from '../bookings/booking-warnings.js';
import type { CatalogueBooking } from '../bookings/catalogue-bookings.port.js';
import { diffVariants, generateVariants } from './generate-variants.js';

// The options of a service (add-option-services design D1 · D4 · D6 · P2.OPT.01 / 02 · P2-RULE-02): the
// view every staff member reads and the write — replace the groups and values, regenerate the variants,
// close the prices of what goes, switch SIMPLE → OPTIONS. `set` runs inside the caller's transaction; the
// endpoint (ServiceOptionsWrites) and the service create (#12) both call it.

export const VARIANTS_ARCHIVED_WITH_PRICES = 'variants_archived_with_prices';
export const SIMPLE_PRICES_CLOSED = 'simple_prices_closed';

/** A `Warning` of Part 2 (`code`, `params`, `items`); `params.count` = the number of items. */
export interface OptionsWarning {
  readonly code: string;
  readonly params: { readonly count: number };
  readonly items: readonly Record<string, unknown>[];
}

export interface OptionsSetResult {
  readonly view: OptionsViewDto;
  /** The groups and values as they were before the write — the audit row's `before`. */
  readonly before: readonly OptionGroupDto[];
  readonly warnings: readonly OptionsWarning[];
  /** False when the body equals the stored groups and values: nothing was written (reading 13). */
  readonly changed: boolean;
}

const notFound = () => new ProblemException(ErrorCode.NOT_FOUND, 404);
const alreadyExists = () => new ProblemException(ErrorCode.ALREADY_EXISTS, 409);

interface TargetValue {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly sort_order: number;
  readonly isNew: boolean;
}
interface TargetGroup {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly sort_order: number;
  readonly isNew: boolean;
  readonly values: readonly TargetValue[];
}

/** The members a group or value update writes. */
const namesOf = (row: { name_mm: string; name_en: string | null; sort_order: number }) => ({
  name_mm: row.name_mm,
  name_en: row.name_en,
  sort_order: row.sort_order,
});

const toDto = (groups: readonly GroupRow[]): OptionGroupDto[] =>
  groups.map((group) => ({
    id: group.id,
    name_mm: group.name_mm,
    name_en: group.name_en,
    sort_order: group.sort_order,
    values: group.values.map((value) => ({
      id: value.id,
      name_mm: value.name_mm,
      name_en: value.name_en,
      sort_order: value.sort_order,
    })),
  }));

/** The position of every value in group order, then value order — how a variant's `value_ids` are sorted. */
function valueOrderOf(groups: readonly GroupRow[]): Map<string, number> {
  const order = new Map<string, number>();
  for (const [g, group] of groups.entries()) {
    for (const [v, value] of group.values.entries()) order.set(value.id, g * 1000 + v);
  }
  return order;
}

@Injectable()
export class ServiceOptions {
  constructor(
    private readonly repository: OptionsRepository,
    private readonly clock: Clock,
    private readonly bookingReads: BookingWarningReads,
  ) {}

  /** P2.OPT.01 — the current groups, values and variants; a SIMPLE service has none (P2-RULE-11). */
  async view(db: Tx, serviceId: string): Promise<OptionsViewDto> {
    const today = todayMmt(this.clock.now());
    const groups = await this.repository.currentGroups(db, serviceId);
    const variants = await this.repository.currentVariants(db, serviceId, valueOrderOf(groups));
    const sold = await this.repository.soldAtBranches(
      db,
      serviceId,
      variants.map((variant) => variant.id),
      today,
    );
    return {
      groups: toDto(groups),
      variants: variants.map((variant) => ({
        id: variant.id,
        value_ids: [...variant.value_ids],
        variant_key: variant.variant_key,
        sold_at_branch_ids: sold.get(variant.id) ?? [],
      })),
    };
  }

  /** P2.OPT.02 steps 1 – 8 of design D4, inside the caller's transaction. */
  async set(tx: Tx, serviceId: string, body: OptionsSetBody): Promise<OptionsSetResult> {
    // 1. The service row first: it serialises two admins and an options write against a price-grid write.
    const service = isUuid(serviceId) ? await this.repository.lockService(tx, serviceId) : null;
    if (service === null || service.archived_at !== null) throw notFound();
    const now = this.clock.now();
    const today = todayMmt(now);

    // 2. Every sent id is a current group of this service / a current value of that group (OS-3); names
    // are unique among the resulting rows (reading 4).
    const current = await this.repository.currentGroups(tx, service.id);
    const target = this.targetOf(current, body, now);

    // 3 + 4. The target state and the variant diff, computed before anything is written.
    const currentOrder = valueOrderOf(current);
    const variants = await this.repository.currentVariants(tx, service.id, currentOrder);
    const combinations = generateVariants(
      target.map((group) => group.values.map((value) => value.id)),
    );
    const diff = diffVariants(
      variants.map((variant) => ({ id: variant.id, key: variant.variant_key })),
      combinations,
    );

    // 5. The number of groups cannot change while a variant is priced today or later.
    if (
      current.length !== target.length &&
      (await this.repository.hasOpenPrice(
        tx,
        variants.map((variant) => variant.id),
        today,
      ))
    ) {
      throw new ProblemException(ErrorCode.HAS_VARIANT_PRICES, 422);
    }

    const before = toDto(current);
    const groupWrites = this.groupWrites(current, target);
    const switching = service.pricing_mode === ServicePricingMode.SIMPLE;
    const changed =
      switching ||
      diff.archive.length > 0 ||
      diff.create.length > 0 ||
      groupWrites.archiveGroups.length +
        groupWrites.archiveValues.length +
        groupWrites.insertGroups.length +
        groupWrites.insertValues.length +
        groupWrites.updateGroups.length +
        groupWrites.updateValues.length >
        0;
    if (!changed) {
      return { view: await this.view(tx, service.id), before, warnings: [], changed: false };
    }

    // Writes: archive first (it frees the names the DB's partial unique indexes hold), then update, insert.
    const repo = this.repository;
    await repo.archiveValues(tx, groupWrites.archiveValues, now);
    await repo.archiveGroups(tx, groupWrites.archiveGroups, now);
    // A rename may take the name a sibling is giving up (or swap two names), and the partial unique indexes are
    // checked per statement: the rows whose name changes first park on a name of their own, then take the
    // final one (review of #123). The final names were checked unique above.
    await repo.parkGroupNames(
      tx,
      groupWrites.updateGroups.filter((group) => group.nameChanged).map((group) => group.id),
    );
    await repo.parkValueNames(
      tx,
      groupWrites.updateValues.filter((value) => value.nameChanged).map((value) => value.id),
    );
    for (const group of groupWrites.updateGroups)
      await repo.updateGroup(tx, group.id, namesOf(group), now);
    for (const value of groupWrites.updateValues)
      await repo.updateValue(tx, value.id, namesOf(value), now);
    await repo.insertGroups(
      tx,
      groupWrites.insertGroups.map((group) => ({
        id: group.id,
        service_id: service.id,
        ...namesOf(group),
      })),
    );
    await repo.insertValues(
      tx,
      groupWrites.insertValues.map((value) => ({
        id: value.id,
        option_group_id: value.option_group_id,
        ...namesOf(value),
      })),
    );
    let sequence = 1000;
    await repo.insertVariants(
      tx,
      service.id,
      diff.create.map((combination) => ({
        id: uuidV7(now.getTime() + (sequence += 1)),
        variant_key: combination.key,
        values: combination.valueIds.map((valueId) => ({
          id: uuidV7(now.getTime() + (sequence += 1)),
          option_value_id: valueId,
        })),
      })),
    );

    // 6. The prices of the archived variants end today (P2-RULE-04 #5).
    const warnings: OptionsWarning[] = [];
    const archivedIds = diff.archive.map((variant) => variant.id);
    const closed = await repo.lockOpenPrices(tx, service.id, archivedIds, today);
    await repo.closeAsOfToday(tx, closed, today, now);
    await repo.archiveVariants(tx, archivedIds, now);
    // The bookings that still hold an archived combination are listed with it (owner BW6 · reading 8): a combination
    // with bookings and no price row is listed with `rows` = [].
    const holding =
      archivedIds.length === 0
        ? []
        : await this.bookingReads.holdingVariants(tx, { variant_ids: archivedIds, from: today });
    if (closed.length > 0 || holding.length > 0) {
      warnings.push(await this.archivedWarning(tx, variants, closed, holding));
    }

    // 7. SIMPLE → OPTIONS: the simple (variant-null) rows end today and the mode switches (OS-4).
    if (switching) {
      const simple = await repo.lockOpenPrices(tx, service.id, null, today);
      await repo.closeAsOfToday(tx, simple, today, now);
      await repo.setPricingMode(tx, service.id, ServicePricingMode.OPTIONS, now);
      if (simple.length > 0) {
        warnings.push({
          code: SIMPLE_PRICES_CLOSED,
          params: { count: simple.length },
          items: simple.map((row) => ({
            branch_id: row.branch_id,
            location_type: row.location_type,
            employee_id: row.employee_id,
            price_amount: moneyToWire(row.price_amount as Mmk),
          })),
        });
      }
    }

    // 8. The caller emits one audit row for a changed write.
    return { view: await this.view(tx, service.id), before, warnings, changed: true };
  }

  /**
   * P2.SVC.04 `pricing_mode: 1` on an OPTIONS service (design D5 · reading 8), inside the caller's transaction
   * and after it locked the service row: 422 `has_variant_prices` while any variant has a price row effective
   * today or later (before any write), else the current groups, values and variants are archived. The caller
   * writes `pricing_mode` and its own audit row.
   */
  async toSimple(tx: Tx, serviceId: string): Promise<void> {
    const now = this.clock.now();
    const groups = await this.repository.currentGroups(tx, serviceId);
    const variants = await this.repository.currentVariants(tx, serviceId, valueOrderOf(groups));
    const variantIds = variants.map((variant) => variant.id);
    if (await this.repository.hasOpenPrice(tx, variantIds, todayMmt(now))) {
      throw new ProblemException(ErrorCode.HAS_VARIANT_PRICES, 422);
    }
    await this.repository.archiveVariants(tx, variantIds, now);
    await this.repository.archiveValues(
      tx,
      groups.flatMap((group) => group.values.map((value) => value.id)),
      now,
    );
    await this.repository.archiveGroups(
      tx,
      groups.map((group) => group.id),
      now,
    );
  }

  /** The resulting groups and values with their ids; refuses an unknown id (404) and a repeated name (409). */
  private targetOf(current: readonly GroupRow[], body: OptionsSetBody, now: Date): TargetGroup[] {
    const groupById = new Map(current.map((group) => [group.id, group]));
    let sequence = 0;
    const newId = () => uuidV7(now.getTime() + (sequence += 1));
    const target = body.groups.map((sent, position): TargetGroup => {
      const stored = sent.id === undefined ? undefined : groupById.get(sent.id.toLowerCase());
      if (sent.id !== undefined && stored === undefined) throw notFound();
      const valueById = new Map((stored?.values ?? []).map((value) => [value.id, value]));
      const values = sent.values.map((value, index): TargetValue => {
        if (value.id !== undefined && !valueById.has(value.id.toLowerCase())) throw notFound();
        return {
          id: value.id === undefined ? newId() : value.id.toLowerCase(),
          name_mm: value.name_mm,
          name_en: value.name_en ?? null,
          sort_order: index,
          isNew: value.id === undefined,
        };
      });
      return {
        id: stored?.id ?? newId(),
        name_mm: sent.name_mm,
        name_en: sent.name_en ?? null,
        sort_order: position,
        isNew: stored === undefined,
        values,
      };
    });
    const groupNames = target.map((group) => group.name_mm);
    if (new Set(groupNames).size !== groupNames.length) throw alreadyExists();
    for (const group of target) {
      const valueNames = group.values.map((value) => value.name_mm);
      if (new Set(valueNames).size !== valueNames.length) throw alreadyExists();
    }
    return target;
  }

  /** Update by id, insert without id, archive the missing — only what really differs. */
  private groupWrites(current: readonly GroupRow[], target: readonly TargetGroup[]) {
    const keptGroups = new Set(target.map((group) => group.id));
    const keptValues = new Set(target.flatMap((group) => group.values.map((value) => value.id)));
    const storedGroups = new Map(current.map((group) => [group.id, group]));
    const storedValues = new Map(
      current.flatMap((group) => group.values.map((value) => [value.id, value] as const)),
    );
    const differs = (
      stored: { name_mm: string; name_en: string | null; sort_order: number },
      next: { name_mm: string; name_en: string | null; sort_order: number },
    ) =>
      stored.name_mm !== next.name_mm ||
      stored.name_en !== next.name_en ||
      stored.sort_order !== next.sort_order;
    return {
      archiveGroups: current.filter((group) => !keptGroups.has(group.id)).map((group) => group.id),
      archiveValues: current
        .flatMap((group) => group.values)
        .filter((value) => !keptValues.has(value.id))
        .map((value) => value.id),
      updateGroups: target.flatMap((group) => {
        const stored = storedGroups.get(group.id);
        return stored !== undefined && differs(stored, group)
          ? [{ ...group, nameChanged: stored.name_mm !== group.name_mm }]
          : [];
      }),
      updateValues: target.flatMap((group) =>
        group.values.flatMap((value) => {
          const stored = storedValues.get(value.id);
          return stored !== undefined && differs(stored, value)
            ? [{ ...value, nameChanged: stored.name_mm !== value.name_mm }]
            : [];
        }),
      ),
      insertGroups: target.filter((group) => group.isNew),
      insertValues: target.flatMap((group) =>
        group.values
          .filter((value) => value.isNew)
          .map((value) => ({ ...value, option_group_id: group.id })),
      ),
    };
  }

  /** `variants_archived_with_prices` — one item per archived variant that had a current or future row. */
  private async archivedWarning(
    tx: Tx,
    variants: readonly VariantRow[],
    closed: readonly OpenPriceRow[],
    holding: readonly CatalogueBooking[],
  ): Promise<OptionsWarning> {
    const byVariant = new Map<string, OpenPriceRow[]>();
    for (const row of closed) {
      if (row.service_variant_id === null) continue;
      byVariant.set(row.service_variant_id, [
        ...(byVariant.get(row.service_variant_id) ?? []),
        row,
      ]);
    }
    const bookingsOf = new Map<string, CatalogueBooking[]>();
    for (const booking of holding) {
      for (const variantId of new Set(
        booking.items.flatMap((item) =>
          item.service_variant_id === null ? [] : [item.service_variant_id],
        ),
      )) {
        bookingsOf.set(variantId, [...(bookingsOf.get(variantId) ?? []), booking]);
      }
    }
    const listed = variants.filter(
      (variant) => byVariant.has(variant.id) || bookingsOf.has(variant.id),
    );
    const valueIds = listed.flatMap((variant) => variant.value_ids);
    const names = new Map(
      (await this.repository.valuesById(tx, valueIds)).map((value) => [value.id, value]),
    );
    const items = listed.map((variant) => {
      const values = variant.value_ids.flatMap((id) => names.get(id) ?? []);
      return {
        service_variant_id: variant.id,
        label_mm: optionLabel(values, 'my'),
        label_en: optionLabel(values, 'en'),
        rows: (byVariant.get(variant.id) ?? []).map((row) => ({
          branch_id: row.branch_id,
          location_type: row.location_type,
          price_amount: moneyToWire(row.price_amount as Mmk),
        })),
        bookings: (bookingsOf.get(variant.id) ?? []).map((row) => bookingItem(row)),
      };
    });
    return { code: VARIANTS_ARCHIVED_WITH_PRICES, params: { count: items.length }, items };
  }
}
