import { Injectable } from '@nestjs/common';
import { type CatalogueRow, parseCatalogue } from '@point/shared';
import fileRows from '@point/shared/definitions/notifications.json' with { type: 'json' };

// packages/shared/definitions/notifications.json, validated when the API starts (add-notifications-inbox
// design D3 · P8-RULE-02): a bad row stops the start, naming the code and the member (the Zod issue path).
// Tests replace the rows with `use(rows)`.
@Injectable()
export class NotificationCatalogue {
  private rows = new Map<string, CatalogueRow>();

  constructor() {
    this.use(fileRows);
  }

  use(rows: unknown): void {
    this.rows = new Map(parseCatalogue(rows).map((row) => [row.code, row]));
  }

  get(code: string): CatalogueRow | undefined {
    return this.rows.get(code);
  }

  all(): readonly CatalogueRow[] {
    return [...this.rows.values()];
  }
}
