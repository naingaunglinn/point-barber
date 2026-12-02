import { Injectable } from '@nestjs/common';
import { ErrorCode, type Mmk, type VariantCellDto, moneyToWire, optionLabel } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { CatalogRepository } from '../repositories/catalog.repository.js';
import { OptionsRepository } from '../repositories/options.repository.js';
import { resolvePrice } from '../price-quote/resolve-price.js';

// P2.OPT.03 — the resolved cells a picker needs (add-option-services design D6 · P2-RULE-03 · readings 5, 6):
// each current variant at one branch, location and date, priced by the one row resolver the quote uses, so a
// cell and the line added from it always carry the same price.

export interface CellRequest {
  readonly serviceId: string;
  readonly branchId: string;
  readonly locationType: number;
  /** A Myanmar business date. */
  readonly asOf: string;
}

@Injectable()
export class VariantCells {
  constructor(
    private readonly options: OptionsRepository,
    private readonly catalog: CatalogRepository,
  ) {}

  /** 404 for an unknown service; an archived one is a management read, decided by the caller (`archivedOk`). */
  async resolve(db: Tx, request: CellRequest, archivedOk: boolean): Promise<VariantCellDto[]> {
    const service = isUuid(request.serviceId)
      ? await this.options.service(db, request.serviceId)
      : null;
    if (service === null || (service.archived_at !== null && !archivedOk)) {
      throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    }
    const groups = await this.options.currentGroups(db, request.serviceId);
    const order = new Map(
      groups.flatMap((group, g) =>
        group.values.map((value, v) => [value.id, g * 1000 + v] as const),
      ),
    );
    const names = new Map(
      groups.flatMap((group) => group.values.map((value) => [value.id, value] as const)),
    );
    const variants = await this.options.currentVariants(db, request.serviceId, order);
    const branchMinutes = await this.options.branchDuration(
      db,
      request.serviceId,
      request.branchId,
    );
    const rows =
      branchMinutes === null
        ? []
        : ((await this.catalog.priceRows(db, request.branchId, [request.serviceId])).get(
            request.serviceId,
          ) ?? []);
    return variants.map((variant) => {
      const values = variant.value_ids.flatMap((id) => names.get(id) ?? []);
      const base = {
        id: variant.id,
        value_ids: [...variant.value_ids],
        label_mm: optionLabel(values, 'my'),
        label_en: optionLabel(values, 'en'),
      };
      const price = resolvePrice(rows, {
        date: request.asOf,
        location: request.locationType,
        employeeId: null,
        variantId: variant.id,
      });
      if (price === null || branchMinutes === null) {
        return { ...base, price_amount: null, duration_minutes: null, sold: false };
      }
      return {
        ...base,
        price_amount: moneyToWire(price.row.price_amount as Mmk),
        duration_minutes: price.row.duration_minutes ?? branchMinutes,
        sold: true,
      };
    });
  }
}
