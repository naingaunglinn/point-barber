import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { CatalogRepository } from '../repositories/catalog.repository.js';

// The names of the chosen option values of variants, in group order (add-staff-booking design D8): what a booking
// item shows as its variant label (`optionLabel` of `packages/shared` joins them). Read from the catalogue as it is
// now, archived values included, so a stored booking item keeps a label after an option is renamed or archived.
export interface VariantValueNames {
  readonly name_mm: string;
  readonly name_en: string | null;
}

@Injectable()
export class VariantLabels {
  constructor(private readonly repository: CatalogRepository) {}

  /** One query for any number of variants; a variant without values is absent. */
  of(db: Tx, variantIds: readonly string[]): Promise<Map<string, VariantValueNames[]>> {
    return this.repository.variantValues(db, [...new Set(variantIds)]);
  }
}
