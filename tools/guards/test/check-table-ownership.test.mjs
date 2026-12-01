import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

const guard = resolve(dirname(fileURLToPath(import.meta.url)), '../check-table-ownership.mjs');
const roots = [];

/** A temporary repository tree: { path: contents }. */
function tree(files) {
  const root = mkdtempSync(join(tmpdir(), 'check-table-ownership-'));
  roots.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

function run(root) {
  const result = spawnSync(process.execPath, [guard, `--root=${root}`], { encoding: 'utf8' });
  return { status: result.status, out: result.stdout, err: result.stderr };
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const MAP = 'docs/engineering/module-map.md';
/** A module-map.md with the given rows in its "Table ownership" section. */
function map(...rows) {
  return [
    '# Module map',
    '',
    '## Table ownership',
    '',
    '| Module | Writes | Added by |',
    '| --- | --- | --- |',
    ...rows,
    '',
    '## Advisory lock keys',
    '',
    '| `x` | `y` | `z` |',
    '',
  ].join('\n');
}
/** A file whose line `line` (1-based) is `text`. */
function atLine(line, text) {
  return `${'\n'.repeat(line - 1)}${text}\n`;
}
const REPOS = 'apps/api/src/modules';
const TAIL = "call the owning module's service in the caller's transaction (CG-ARCH-02)";
const REAL_TREE = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

describe('tools/guards/check-table-ownership.mjs (§24 row 16 · CG-ARCH-02)', () => {
  // Scenario: The catalog repository writing `sales` fails
  it("fails on a repository that writes another module's table", () => {
    const { status, err } = run(
      tree({
        [MAP]: map('| `sales` | `sales` | add-walkin-visit-checkout |'),
        [`${REPOS}/catalog/repositories/catalog.repository.ts`]: atLine(
          41,
          'await tx.sales.update({ where: { id }, data: { status: SaleStatus.CANCELLED } });',
        ),
      }),
    );
    expect(status).toBe(1);
    expect(err).toBe(
      `check-table-ownership: ${REPOS}/catalog/repositories/catalog.repository.ts:41 — catalog does not own sales (module-map.md, Table ownership); ${TAIL}\n`,
    );
  });

  // Scenario: A raw write to another module's table fails, the own table and a read pass
  it('reports a raw write to another table only, not an own write or a read', () => {
    const file = [
      ...Array.from({ length: 11 }, () => ''),
      'await tx.$executeRaw`UPDATE visits SET status = 3 WHERE id = ${id}::uuid`;',
      ...Array.from({ length: 5 }, () => ''),
      'await tx.customers.create({ data });',
      ...Array.from({ length: 5 }, () => ''),
      'const lines = await db.sale_items.findMany({ where: { sale_id } });',
    ].join('\n');
    const { status, err } = run(
      tree({
        [MAP]: map('| `booking` | `customers` | a |', '| `delivery` | `visits` | b |'),
        [`${REPOS}/booking/repositories/customers.repository.ts`]: file,
      }),
    );
    expect(status).toBe(1);
    expect(err).toBe(
      `check-table-ownership: ${REPOS}/booking/repositories/customers.repository.ts:12 — booking does not own visits (module-map.md, Table ownership); ${TAIL}\n`,
    );
  });

  // Scenario: A module with no row owns nothing, a `nothing yet` row writes nothing
  it('gives nothing to a module with no row or a "nothing yet" row', () => {
    const { status, err } = run(
      tree({
        [MAP]: map('| `catalog` | nothing yet — reads services, service_prices | a |'),
        [`${REPOS}/catalog/repositories/service-list.repository.ts`]:
          'await tx.services.create({ data });\n',
        [`${REPOS}/payroll/repositories/payroll-runs.repository.ts`]:
          'await tx.payroll_runs.update({ where: { id }, data });\n',
      }),
    );
    expect(status).toBe(1);
    expect(err).toContain('catalog does not own services');
    expect(err).toContain('payroll does not own payroll_runs');
  });

  // Scenario: An upsert's `DO UPDATE` and a row lock are not writes to a table
  it('does not read DO UPDATE SET or FOR UPDATE as a write', () => {
    const file = [
      ...Array.from({ length: 123 }, () => ''),
      'INSERT INTO settings (id, key, value) VALUES (${id}::uuid, ${key}, ${value}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;',
      'SELECT id FROM settings WHERE key = ${key} FOR UPDATE`;',
      'select id from settings for no key update',
      'do update set a = 1',
    ].join('\n');
    const { status, out, err } = run(
      tree({
        [MAP]: map('| `platform` | `settings` | a |'),
        [`${REPOS}/platform/repositories/settings.repository.ts`]: file,
      }),
    );
    expect(err).toBe('');
    expect(status).toBe(0);
    expect(out).toBe('check-table-ownership: ok — every repository writes only its own tables\n');
  });

  // Scenario: A file outside `repositories/` is not read (nor a test file, a comment or a read)
  it('reads only repositories/*.ts files, without comments and test files', () => {
    const { status } = run(
      tree({
        [MAP]: map('| `catalog` | `services` | a |'),
        [`${REPOS}/catalog/pilot/pilot-catalogue.ts`]: 'await tx.roles.create({ data });\n',
        [`${REPOS}/people/repositories/people.repository.test.ts`]: 'await tx.roles.create({});\n',
        [`${REPOS}/people/repositories/a.repository.ts`]:
          '// await tx.roles.create({})\n/** UPDATE until the end */\n',
      }),
    );
    expect(status).toBe(0);
  });

  // Scenario: One table under two modules fails
  it('fails when one table is listed under two modules', () => {
    const { status, err } = run(
      tree({
        [MAP]: map(
          '| `auth` | `users`, `login_otps` | add-foundation-auth-access |',
          '| `people` | `users`, `employees` | add-foundation-auth-access |',
        ),
      }),
    );
    expect(status).toBe(1);
    expect(err).toBe(
      `check-table-ownership: ${MAP} — users is listed under two modules (auth, people) in module-map.md; a table has one owner (CG-ARCH-02)\n`,
    );
  });

  it('does not report a table listed twice for one module', () => {
    const { status } = run(
      tree({ [MAP]: map('| `people` | `roles` | a |', '| `people` | `roles`, `branches` | b |') }),
    );
    expect(status).toBe(0);
  });

  // Scenario: A missing list fails
  it('fails when module-map.md or its "Table ownership" list is missing', () => {
    const expected = `check-table-ownership: ${MAP} — module-map.md has no "Table ownership" list (CG-ARCH-02)\n`;
    const missing = run(tree({ 'apps/x.txt': '' }));
    expect(missing.status).toBe(1);
    expect(missing.err).toBe(expected);
    const none = run(tree({ [MAP]: '# Module map\n\n## Other\n' }));
    expect(none.status).toBe(1);
    expect(none.err).toBe(expected);
  });

  // Scenario: a note after the first ` — ` or `reads` is not a table
  it('does not give `daily_closings` to a "nothing yet — reads" row', () => {
    const { status, err } = run(
      tree({
        [MAP]: map('| `cash-closing` | nothing yet — reads daily_closings | a |'),
        [`${REPOS}/cash-closing/repositories/daily-closings.repository.ts`]:
          'await tx.daily_closings.create({ data });\n',
      }),
    );
    expect(status).toBe(1);
    expect(err).toContain('cash-closing does not own daily_closings');
  });

  it('reads the scheduling, catalog and settings rows of the real module-map.md syntax', () => {
    const { status, err } = run(
      tree({
        [MAP]: map(
          '| `scheduling` | `schedule_patterns`, `schedule_shifts` — the pattern save and the job `shifts.generate` (queue in `db/scripts/migrate.mjs`) | add-schedule-patterns |',
          '| `catalog` | `service_categories`, `services`, `branch_services`, `service_prices` (close only) · reads `employee_service_eligibilities` | add-service-catalogue |',
          '| `platform` | `settings` (insert / update, never delete) · `settings_history` (written only by the trigger `settings_history_trg`) | add-settings-store |',
        ),
        [`${REPOS}/scheduling/repositories/s.repository.ts`]: [
          'await tx.schedule_patterns.create({});',
          'await tx.schedule_shifts.update({});',
          'await tx.shifts.create({});',
        ].join('\n'),
        [`${REPOS}/catalog/repositories/c.repository.ts`]: [
          'await tx.services.create({});',
          'await tx.service_prices.update({});',
          'await tx.employee_service_eligibilities.create({});',
        ].join('\n'),
        [`${REPOS}/platform/repositories/p.repository.ts`]: [
          'await tx.settings.upsert({});',
          'await tx.settings_history.create({});',
          'await tx.settings_history_trg.create({});',
        ].join('\n'),
      }),
    );
    expect(status).toBe(1);
    expect(err.trim().split('\n')).toEqual([
      `check-table-ownership: ${REPOS}/catalog/repositories/c.repository.ts:3 — catalog does not own employee_service_eligibilities (module-map.md, Table ownership); ${TAIL}`,
      `check-table-ownership: ${REPOS}/platform/repositories/p.repository.ts:3 — platform does not own settings_history_trg (module-map.md, Table ownership); ${TAIL}`,
      `check-table-ownership: ${REPOS}/scheduling/repositories/s.repository.ts:3 — scheduling does not own shifts (module-map.md, Table ownership); ${TAIL}`,
    ]);
  });

  // Scenario: A made-up ignore comment does not hide a hit
  it('is not silenced by an ignore comment', () => {
    const { status } = run(
      tree({
        [MAP]: map('| `catalog` | `services` | a |'),
        [`${REPOS}/catalog/repositories/c.repository.ts`]:
          '// guard-ignore check-table-ownership\nawait tx.sales.update({}); // nolint\n',
      }),
    );
    expect(status).toBe(1);
  });

  it('the real tree passes once the list is complete and users moved to auth', () => {
    expect(run(REAL_TREE).status).toBe(0);
  });
});
