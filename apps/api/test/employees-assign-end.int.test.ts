import { BookingStatus, businessDateOf } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { bookingAt } from './builders/bookings.js';
import { addCodeToRole } from './helpers/branches.js';
import { createPerson, testCompany } from './helpers/people.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-employee-management tasks 6.2 / 6.3 — organization spec "A branch assignment is ended with a date and
// warns about later bookings" (P1.EMP.08 · D-EMP-01 · D-BKG-19 · F-P1-04 · API-PERM-02 · design D2 / D11).
// Monday 05/Oct/2026 at 9:30 AM MMT. Bookings are written by the SQL builder, never by the booking endpoint.
const E = FIXTURE_IDS.employees;
const { B1, B3 } = FIXTURE_IDS.branches;
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let hnin: Caller;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T09:30:00+06:30') });
  await addCodeToRole(t.prisma, 'Manager', 'employee.branch_assign');
  [kyawZin, hnin] = await Promise.all([t.signIn('E001'), t.signIn('E002')]);
});
afterAll(async () => {
  await t.close();
});

const end = (employeeId: string, assignmentId: string, body: object, caller: Caller = kyawZin) =>
  t.http
    .post(`/api/v1/employees/${employeeId}/branches/${assignmentId}/end`)
    .set('Cookie', caller.cookie)
    .send(body);
const rowOf = (employeeId: string, branchId: string) =>
  t.prisma.employee_branches.findFirstOrThrow({
    where: { employee_id: employeeId, branch_id: branchId },
    orderBy: { effective_from: 'desc' },
  });
const auditOf = (res: { headers: Record<string, unknown> }) =>
  t.prisma.audit_events.findMany({ where: { request_id: res.headers['x-request-id'] as string } });
const day = (value: Date | null) => (value === null ? null : businessDateOf(value));

describe('add-employee-management · organization · A branch assignment is ended with a date', () => {
  it('Scenario: Ma Hnin ends Ko Min B3 on 31/Oct and is warned about the 02/Nov booking only', async () => {
    const at = (iso: string) => new Date(iso);
    const later = await bookingAt(t.prisma, {
      branch: B3,
      status: BookingStatus.BOOKED,
      startsAt: at('2026-11-02T10:00:00+06:30'),
      employee: 'E005',
    });
    await bookingAt(t.prisma, {
      branch: B3,
      status: BookingStatus.BOOKED,
      startsAt: at('2026-10-20T10:00:00+06:30'),
      employee: 'E005',
    });
    // Not listed: another branch, and a booking of another barber.
    await bookingAt(t.prisma, {
      branch: B1,
      status: BookingStatus.BOOKED,
      startsAt: at('2026-11-03T10:00:00+06:30'),
      employee: 'E005',
    });
    await bookingAt(t.prisma, {
      branch: B3,
      status: BookingStatus.BOOKED,
      startsAt: at('2026-11-03T11:00:00+06:30'),
      employee: 'E004',
    });
    const row = await rowOf(E.E005, B3);
    const res = await end(E.E005, row.id, { effective_to: '2026-10-31' }, hnin);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: row.id,
      effective_from: '2026-09-01',
      effective_to: '2026-10-31',
    });
    expect(res.body.branch.code).toBe('B3');
    expect(res.body.warnings).toStrictEqual([
      {
        code: 'future_bookings',
        items: [{ id: later, starts_at: '2026-11-02T10:00:00+06:30', customer_name: 'Ma Su' }],
      },
    ]);
    const audit = await auditOf(res);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: 'employee.branch_end', branch_id: B3, source: 1 });
    // The bookings are not changed.
    expect(
      await t.prisma.bookings.count({
        where: { booked_employee_id: E.E005, status: BookingStatus.BOOKED },
      }),
    ).toBe(3);
  });

  it('Scenario: nothing later — warnings is an empty list', async () => {
    const row = await rowOf(E.E004, B3);
    const res = await end(E.E004, row.id, { effective_to: '2026-12-31' });
    expect([res.status, res.body.warnings]).toStrictEqual([200, []]);
  });

  it('Scenario: before it began — 400 too_small with the minimum, nothing written', async () => {
    const row = await rowOf(E.E007, FIXTURE_IDS.branches.B2);
    const res = await end(E.E007, row.id, { effective_to: '2026-08-31' });
    expect(res.status).toBe(400);
    expect(res.body.errors[0]).toMatchObject({
      field: 'effective_to',
      code: 'too_small',
      params: { minimum: '2026-09-01' },
    });
    expect((await rowOf(E.E007, FIXTURE_IDS.branches.B2)).effective_to).toBeNull();
    expect(await auditOf(res)).toHaveLength(0);
  });

  it('Scenario: ended twice — the same date 200 and no change, another date 409', async () => {
    const row = await rowOf(E.E009, B3);
    const same = await end(E.E009, row.id, { effective_to: '2026-09-30' });
    expect(same.status).toBe(200);
    expect(same.body.effective_to).toBe('2026-09-30');
    expect(await auditOf(same)).toHaveLength(0);
    const other = await end(E.E009, row.id, { effective_to: '2026-10-05' });
    expect([other.status, other.body.code]).toStrictEqual([409, 'invalid_transition']);
    expect(day((await rowOf(E.E009, B3)).effective_to)).toBe('2026-09-30');
  });

  it('Scenario: Ma Hnin cannot end Ko Htet B1 assignment — 403', async () => {
    const row = await rowOf(E.E006, B1);
    const res = await end(E.E006, row.id, { effective_to: '2026-10-31' }, hnin);
    expect([res.status, res.body.code]).toStrictEqual([403, 'forbidden']);
    expect((await rowOf(E.E006, B1)).effective_to).toBeNull();
  });

  it('Scenario: the pair must match — another employee assignment id and an unknown id are 404', async () => {
    const aung = await rowOf(E.E004, B3);
    const other = await end(E.E006, aung.id, { effective_to: '2026-10-31' });
    expect([other.status, other.body.code]).toStrictEqual([404, 'not_found']);
    const unknown = await end(E.E006, '00000000-0000-7000-8000-00000000dead', {
      effective_to: '2026-10-31',
    });
    expect([unknown.status, unknown.body.code]).toStrictEqual([404, 'not_found']);
  });

  it('Scenario: the audit row carries the assignment branch, not the primary branch (task 6.3)', async () => {
    const person = await createPerson(t.prisma, await testCompany(t.prisma), {
      branches: [
        { id: B1, from: '2026-09-01' },
        { id: B3, from: '2026-09-15' },
      ],
    });
    const row = await rowOf(person.employeeId, B3);
    const res = await end(person.employeeId, row.id, { effective_to: '2026-10-31' });
    expect(res.status).toBe(200);
    const audit = await auditOf(res);
    expect(audit).toHaveLength(1);
    expect(audit[0]?.branch_id).toBe(B3);
  });
});
