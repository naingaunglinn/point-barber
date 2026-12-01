import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

const guard = resolve(dirname(fileURLToPath(import.meta.url)), '../check-role-names.mjs');
const roots = [];

/** A temporary repository tree: { path: contents }. */
function tree(files) {
  const root = mkdtempSync(join(tmpdir(), 'check-role-names-'));
  roots.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

function run(root) {
  const result = spawnSync(process.execPath, [guard, `--root=${root}`], { encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const SERVICE = 'apps/api/src/modules/sales/sales-approval.service.ts';

function serviceFile(lines) {
  const body = Array.from({ length: 40 }, () => '');
  for (const [line, text] of Object.entries(lines)) body[Number(line) - 1] = text;
  return body.join('\n');
}

// Spec: platform-runtime, "No comparison against a role name in production code" (row 51).
describe('tools/guards/check-role-names.mjs (CG-SEC-02)', () => {
  it('reports the three forms and the caller.role line', () => {
    const text = serviceFile({
      27: "if (caller.role.name_en === 'Manager') return true;",
      31: "if ('Admin' !== roleName) throw denied();",
      35: "if (['Admin', 'Manager'].includes(roleName)) return true;",
      39: "if (caller.role === 'Manager') return true;",
    });
    const { status, output } = run(tree({ [SERVICE]: text }));
    expect(status).toBe(1);
    for (const line of [27, 31, 35, 39]) expect(output).toContain(`${SERVICE}:${line} `);
    expect(output).toContain(
      'comparison against a role name; ask for the permission code and the scope, never the role (CG-SEC-02)',
    );
  });

  it('passes a permission check', () => {
    const text = serviceFile({ 27: "if (grants.has('sale.finish', branchId)) return true;" });
    const { status, output } = run(tree({ [SERVICE]: text }));
    expect(status).toBe(0);
    expect(output).toContain('ok');
  });

  it('passes tests, role look-ups by name and an ARIA role in apps/web', () => {
    const { status } = run(
      tree({
        'apps/api/test/branches-access.int.test.ts':
          "await addCodeToRole(t.prisma, 'Manager', 'branch.create');\n",
        'apps/api/src/cli/seed.ts':
          "const barber = await prisma.roles.findFirstOrThrow({ where: { name_en: 'Barber' } });\n",
        'apps/web/app/components/modal.tsx': "if (el.role === 'dialog') trapFocus(el);\n",
        'apps/api/src/modules/people/roles/seed-roles.test.ts':
          "expect(role.name_en).toBe('Admin');\n",
      }),
    );
    expect(status).toBe(0);
  });

  it('fails on role.name in apps/web and on a bare role outside the React folders', () => {
    expect(
      run(tree({ 'apps/web/lib/a.ts': "export const x = user.role.name === 'Admin';\n" })).status,
    ).toBe(1);
    expect(
      run(tree({ 'packages/shared/src/a.ts': "export const x = role === 'Admin';\n" })).status,
    ).toBe(1);
  });

  it('does not read a comment as code', () => {
    expect(
      run(tree({ 'apps/api/src/a.ts': "// if (role.name === 'Admin') {}\nexport {};\n" })).status,
    ).toBe(0);
  });
});
