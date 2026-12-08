import { randomUUID } from 'node:crypto';

import { PERMISSIONS } from '@point/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { PermissionCatalogue } from '../src/modules/people/index.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-employee-documents task 1.2 — "`employee.documents` is a private special code …" (P1-RULE-12 · ADR-011):
// the catalogue sync inserts the code and gives it to the Admin role and to every company-admin role (a role
// whose set holds the five role codes) — a copy made before the code existed included — and not to the
// Manager or the Barber; a second sync adds nothing.
const CODE = 'employee.documents';
const ROLE_CODES = ['role.view', 'role.create', 'role.update', 'role.delete', 'role.assign'];
let s: SeededApp;

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:05:00+06:30'));
}, 90_000);
afterAll(() => s.close());

const sync = () =>
  s.app.get(TransactionRunner).run((tx) => s.app.get(PermissionCatalogue).sync(tx, PERMISSIONS));
const holders = async () =>
  (
    await s.prisma.role_permissions.findMany({
      where: { permissions: { code: CODE } },
      select: { roles: { select: { name_en: true } } },
    })
  )
    .map((row) => row.roles.name_en)
    .sort();

describe('add-employee-documents · organization · The sync gives employee.documents to every company-admin role', () => {
  it('Scenario: the seeded Admin holds it; the Manager and the Barber do not', async () => {
    expect(await holders()).toStrictEqual(['Admin']);
    expect(PERMISSIONS.filter((entry) => entry.code === CODE)).toMatchObject([
      { module: 'employee', action: 'documents', kind: 'special', level: 'private' },
    ]);
  });

  it('Scenario: a company-admin copy made before the code existed receives it; a second sync adds nothing', async () => {
    const company = await s.prisma.companies.findFirstOrThrow({ select: { id: true } });
    // The state before this change is deployed: no `employee.documents` row, and a copy of the Admin role.
    // hard-delete: CG-TEST-09 — test rows only; the sync inserts the code again
    await s.prisma.role_permissions.deleteMany({ where: { permissions: { code: CODE } } });
    // hard-delete: CG-TEST-09 — test rows only; the sync inserts the code again
    await s.prisma.permissions.deleteMany({ where: { code: CODE } });
    const copy = randomUUID();
    await s.prisma.roles.create({
      data: { id: copy, company_id: company.id, name_mm: 'Admin copy', name_en: 'Admin copy' },
    });
    const permissions = await s.prisma.permissions.findMany({
      where: { code: { in: ROLE_CODES } },
      select: { id: true },
    });
    await s.prisma.role_permissions.createMany({
      data: permissions.map((permission) => ({
        id: randomUUID(),
        role_id: copy,
        permission_id: permission.id,
      })),
    });

    const first = await sync();
    expect(first.created).toStrictEqual([CODE]);
    expect(await holders()).toStrictEqual(['Admin', 'Admin copy']);

    const second = await sync();
    expect([second.created, second.updated, second.archived, second.restored]).toStrictEqual([
      [],
      [],
      [],
      [],
    ]);
    expect(await holders()).toStrictEqual(['Admin', 'Admin copy']);
  });
});
