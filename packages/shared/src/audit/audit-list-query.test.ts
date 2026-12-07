import { describe, expect, it } from 'vitest';

import { AuditSource } from '../constants/status.js';
import { auditListQuerySchema, resolveAuditRange } from './audit-list-query.js';

// add-audit-log-screen task 1.2 — specs "The list is filtered …", "Dates select occurred_at …" and "Rows are newest
// first, 25 a page by default" (P8.AUD.01 · API-LIM-03 · API-ERR-03). Today is Monday 05/Oct/2026.
const TODAY = '2026-10-05';
const issues = (query: unknown) => {
  const result = auditListQuerySchema.safeParse(query);
  return result.success ? [] : result.error.issues;
};

describe('add-audit-log-screen · audit · The list is filtered by entity, actor, branch, source, action prefix and request', () => {
  it('accepts no filter at all and gives the limit 25', () => {
    expect(auditListQuerySchema.parse({})).toStrictEqual({ limit: 25 });
  });

  it('reads one value or several of branch_id and source as lists, and source as its code', () => {
    const one = '0197f4a0-0000-7000-8000-000000000001';
    const two = '0197f4a0-0000-7000-8000-000000000002';
    expect(auditListQuerySchema.parse({ branch_id: one, source: '1' })).toMatchObject({
      branch_id: [one],
      source: [AuditSource.APP],
    });
    expect(auditListQuerySchema.parse({ branch_id: [one, two], source: ['1', '3'] })).toMatchObject(
      { branch_id: [one, two], source: [AuditSource.APP, AuditSource.SYSTEM_JOB] },
    );
  });

  it('Scenario: A wrong source — the issue sits on source', () => {
    for (const source of ['4', '0', 'x']) {
      expect(issues({ source })).toMatchObject([{ path: ['source'] }]);
    }
  });

  it('refuses an id that is not a uuid, on its own field', () => {
    expect(issues({ entity_id: 'nope' })).toMatchObject([{ path: ['entity_id'] }]);
    expect(issues({ request_id: 'nope' })).toMatchObject([{ path: ['request_id'] }]);
    expect(issues({ actor_user_id: 'nope' })).toMatchObject([{ path: ['actor_user_id'] }]);
    expect(issues({ branch_id: ['nope'] })).toMatchObject([{ path: ['branch_id', 0] }]);
  });
});

describe('add-audit-log-screen · audit · Rows are newest first, 25 a page by default', () => {
  it('Scenario: The limit bounds — 0 is too_small, 1 and 100 pass, 101 is too_big', () => {
    expect(issues({ limit: '0' })).toMatchObject([{ code: 'too_small', path: ['limit'] }]);
    expect(issues({ limit: '1' })).toStrictEqual([]);
    expect(issues({ limit: '100' })).toStrictEqual([]);
    expect(issues({ limit: '101' })).toMatchObject([{ code: 'too_big', path: ['limit'] }]);
  });
});

describe('add-audit-log-screen · audit · Dates select occurred_at by Myanmar day, the last 7 days by default', () => {
  it('Scenario: from after to — the issue sits on to', () => {
    expect(issues({ from: '2026-10-05', to: '2026-10-04' })).toMatchObject([{ path: ['to'] }]);
    expect(issues({ from: '2026-10-05', to: '2026-10-05' })).toStrictEqual([]);
  });

  it('defaults to today − 6 … today (29/Sep … 05/Oct)', () => {
    expect(resolveAuditRange({}, TODAY)).toStrictEqual({
      ok: true,
      from: '2026-09-29',
      to: '2026-10-05',
    });
  });

  it('keeps the dates the caller gave, and fills only the missing end', () => {
    expect(resolveAuditRange({ from: '2026-10-01' }, TODAY)).toStrictEqual({
      ok: true,
      from: '2026-10-01',
      to: TODAY,
    });
    expect(resolveAuditRange({ to: '2026-09-01' }, TODAY)).toStrictEqual({
      ok: false,
      code: 'validation',
    });
  });

  it('Scenario: 366 days pass, 367 do not (both ends counted)', () => {
    expect(resolveAuditRange({ from: '2025-10-05', to: '2026-10-05' }, TODAY)).toMatchObject({
      ok: true,
    });
    expect(resolveAuditRange({ from: '2025-10-04', to: '2026-10-05' }, TODAY)).toStrictEqual({
      ok: false,
      code: 'range_too_long',
      maxDays: 366,
    });
  });

  it('puts the order check before the length check', () => {
    expect(resolveAuditRange({ from: '2026-10-05', to: '2024-01-01' }, TODAY)).toStrictEqual({
      ok: false,
      code: 'validation',
    });
  });

  it('has no future-date check (reading 8)', () => {
    expect(resolveAuditRange({ from: '2026-10-05', to: '2026-12-31' }, TODAY)).toMatchObject({
      ok: true,
    });
  });
});
