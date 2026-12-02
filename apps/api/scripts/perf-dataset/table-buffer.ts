// Rows are written in batches with set-based SQL — `INSERT … SELECT … FROM unnest(text[], …)` — so a batch is one
// statement per table and the triggers of DB Parts 4 / 7 run on every row (add-reports-sales task 2.1 · design D15).
// COPY would need a driver package the repository does not carry; the effect is the same and the statement is
// the app role's own. Every value travels as text and is cast to its column type in the SELECT.

export interface SqlClient {
  $executeRawUnsafe(query: string, ...values: unknown[]): Promise<number>;
  $queryRawUnsafe<T>(query: string, ...values: unknown[]): Promise<T>;
}

export type Cell = string | number | bigint | boolean | Date | null;

export interface Column {
  readonly name: string;
  /** The Postgres type the text is cast to (`uuid`, `bigint`, `timestamptz` …). */
  readonly type: string;
}

const text = (cell: Cell): string | null => {
  if (cell === null) return null;
  if (cell instanceof Date) return cell.toISOString();
  return String(cell);
};

export class TableBuffer {
  private readonly columns: Cell[][];
  rows = 0;

  constructor(
    private readonly statement: (selected: string) => string,
    private readonly layout: readonly Column[],
  ) {
    this.columns = layout.map(() => []);
  }

  /** `INSERT INTO table (cols) <SELECT>` for a plain insert. */
  static insert(table: string, layout: readonly Column[]): TableBuffer {
    const names = layout.map((column) => `"${column.name}"`).join(', ');
    return new TableBuffer((selected) => `INSERT INTO ${table} (${names}) ${selected}`, layout);
  }

  /** An UPDATE joined to the batch: every column but `key` is set from the batch row of the same `key`. */
  static update(table: string, key: string, layout: readonly Column[]): TableBuffer {
    const set = layout
      .filter((column) => column.name !== key)
      .map((column) => `"${column.name}" = u."${column.name}"`)
      .join(', ');
    return new TableBuffer(
      (selected) =>
        `UPDATE ${table} t SET ${set} FROM (${selected}) u WHERE t."${key}" = u."${key}"`,
      layout,
    );
  }

  push(...row: Cell[]): void {
    if (row.length !== this.layout.length) {
      throw new Error(`TableBuffer: ${row.length} values for ${this.layout.length} columns`);
    }
    row.forEach((cell, index) => this.columns[index]?.push(cell));
    this.rows += 1;
  }

  async flush(db: SqlClient): Promise<number> {
    if (this.rows === 0) return 0;
    const written = this.rows;
    const arrays = this.columns.map((cells) => cells.map(text));
    const names = this.layout.map((_, index) => `c${index}`).join(', ');
    const casts = this.layout
      .map((column, index) => `c${index}::${column.type} AS "${column.name}"`)
      .join(', ');
    const unnested = this.layout.map((_, index) => `$${index + 1}::text[]`).join(', ');
    await db.$executeRawUnsafe(
      this.statement(`SELECT ${casts} FROM unnest(${unnested}) AS x(${names})`),
      ...arrays,
    );
    this.columns.forEach((cells) => cells.splice(0));
    this.rows = 0;
    return written;
  }
}
