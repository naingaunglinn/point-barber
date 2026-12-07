import { describe, expect, it } from 'vitest';

import {
  backupCancelSchema,
  backupListQuerySchema,
  backupRunFinishSchema,
  backupRunStartSchema,
  restoreAuthorizeSchema,
} from './backups.js';

// add-backup-restore task 1.5 — "The restore authorisation is validated…" · "The sidecar reports the start
// / the end of a run…" (P8.BAK.01 – 04 · P8.INT.01 / 02 · API-ERR-03 · CG-API-03): the first issue of each
// failure names the Zod code, or the member, the API answers.

const issue = (result: {
  success: boolean;
  error?: { issues: { code: string; path: PropertyKey[] }[] };
}) =>
  result.success
    ? null
    : `${result.error?.issues[0]?.code}:${result.error?.issues[0]?.path.join('.')}`;
const ID = '0194a1c0-0000-7000-8000-000000000001';
const USER = '0194a1c0-0000-7000-8000-000000000002';
const AT = '2026-10-05T03:00:04+06:30';

describe('backupListQuerySchema', () => {
  it('defaults the limit to 25 and reads repeated kind and status as numbers', () => {
    const parsed = backupListQuerySchema.parse({ kind: ['1', '2'], status: '3' });
    expect(parsed).toMatchObject({ limit: 25, kind: [1, 2], status: [3] });
  });

  it.each([
    ['100', true],
    ['101', false],
    ['0', false],
  ])('limit %s passes: %s', (limit, ok) => {
    expect(backupListQuerySchema.safeParse({ limit }).success).toBe(ok);
  });

  it.each([
    [{ kind: '5' }, false],
    [{ kind: '0' }, false],
    [{ kind: '4' }, true],
    [{ status: '4' }, false],
    [{ status: '1' }, true],
    [{ from: '2026-10-05', to: '2026-10-05' }, true],
    [{ from: '05/10/2026' }, false],
  ])('query %j passes: %s', (query, ok) => {
    expect(backupListQuerySchema.safeParse(query).success).toBe(ok);
  });
});

describe('restoreAuthorizeSchema', () => {
  const body = (change: Record<string, unknown>) =>
    restoreAuthorizeSchema.safeParse({
      reason: 'Disk error on the server',
      confirm_backup_date: '2026-10-03',
      ...change,
    });

  it('accepts the body without messages and gives both as null', () => {
    const parsed = restoreAuthorizeSchema.parse({
      reason: ' Disk error ',
      confirm_backup_date: '2026-10-03',
    });
    expect(parsed).toStrictEqual({
      reason: 'Disk error',
      confirm_backup_date: '2026-10-03',
      maintenance_message_mm: null,
      maintenance_message_en: null,
    });
  });

  it('accepts a reason of 1,000 characters and refuses 1,001', () => {
    expect(body({ reason: 'x'.repeat(1_000) }).success).toBe(true);
    expect(issue(body({ reason: 'x'.repeat(1_001) }))).toBe('too_big:reason');
  });

  it('refuses a blank reason', () => {
    expect(issue(body({ reason: '   ' }))).toBe('too_small:reason');
  });

  it('accepts a messages of 200 characters and refuses 201', () => {
    expect(body({ maintenance_message_en: 'x'.repeat(200) }).success).toBe(true);
    expect(issue(body({ maintenance_message_en: 'x'.repeat(201) }))).toBe(
      'too_big:maintenance_message_en',
    );
    expect(issue(body({ maintenance_message_mm: 'x'.repeat(201) }))).toBe(
      'too_big:maintenance_message_mm',
    );
  });

  it('trims a message and turns an empty one into null', () => {
    const parsed = restoreAuthorizeSchema.parse({
      reason: 'r',
      confirm_backup_date: '2026-10-03',
      maintenance_message_en: '  back soon  ',
      maintenance_message_mm: '   ',
    });
    expect(parsed.maintenance_message_en).toBe('back soon');
    expect(parsed.maintenance_message_mm).toBeNull();
  });

  it.each(['03/10/2026', '2026-13-01', '2026-10-3', ''])('refuses the date %j', (date) => {
    expect(body({ confirm_backup_date: date }).success).toBe(false);
  });
});

describe('backupCancelSchema', () => {
  it('trims the reason and keeps 1 – 1,000 characters', () => {
    expect(backupCancelSchema.parse({ reason: ' Wrong backup chosen ' }).reason).toBe(
      'Wrong backup chosen',
    );
    expect(backupCancelSchema.safeParse({ reason: 'x'.repeat(1_000) }).success).toBe(true);
    expect(issue(backupCancelSchema.safeParse({ reason: 'x'.repeat(1_001) }))).toBe(
      'too_big:reason',
    );
    expect(issue(backupCancelSchema.safeParse({ reason: ' ' }))).toBe('too_small:reason');
    expect(issue(backupCancelSchema.safeParse({}))).toBe('invalid_type:reason');
  });
});

describe('backupRunStartSchema', () => {
  const start = (change: Record<string, unknown>) =>
    backupRunStartSchema.safeParse({ id: ID, kind: 1, started_at: AT, ...change });

  it.each([1, 2, 3])('accepts kind %s', (kind) => {
    expect(start({ kind }).success).toBe(true);
  });

  it.each([0, 4, 5])('refuses kind %s', (kind) => {
    expect(start({ kind }).success).toBe(false);
  });

  it('accepts the performer and the reason with kind 3 only', () => {
    expect(
      start({ kind: 3, performed_by_user_id: USER, reason: 'Check before the move' }).success,
    ).toBe(true);
    expect(issue(start({ kind: 1, performed_by_user_id: USER }))).toBe(
      'custom:performed_by_user_id',
    );
    expect(issue(start({ kind: 2, reason: 'x' }))).toBe('custom:reason');
  });

  it('refuses an id that is not a UUID and a time without an offset', () => {
    expect(start({ id: 'abc' }).success).toBe(false);
    expect(start({ started_at: '2026-10-05T03:00:04' }).success).toBe(false);
  });
});

describe('backupRunFinishSchema', () => {
  const finish = (change: Record<string, unknown>) =>
    backupRunFinishSchema.safeParse({
      status: 2,
      finished_at: '2026-10-05T03:02:14+06:30',
      ...change,
    });

  it('accepts SUCCESS with the size, location and checksum', () => {
    expect(
      finish({
        size_bytes: 52_428_800,
        location: 'daily/2026-10-05.dump',
        checksum: 'a'.repeat(64),
      }).success,
    ).toBe(true);
  });

  it('refuses a status outside 2 and 3', () => {
    expect(finish({ status: 1 }).success).toBe(false);
    expect(finish({ status: 4 }).success).toBe(false);
  });

  it('needs a non-blank error_message for FAILED', () => {
    expect(issue(finish({ status: 3 }))).toBe('custom:error_message');
    expect(issue(finish({ status: 3, error_message: '   ' }))).toBe('custom:error_message');
    expect(
      finish({ status: 3, error_message: 'upload: the bucket refused the object' }).success,
    ).toBe(true);
  });

  it('refuses an error_message for SUCCESS', () => {
    expect(issue(finish({ status: 2, error_message: 'x' }))).toBe('custom:error_message');
  });

  it('accepts an error_message of 1,000 characters and refuses 1,001', () => {
    expect(finish({ status: 3, error_message: 'x'.repeat(1_000) }).success).toBe(true);
    expect(issue(finish({ status: 3, error_message: 'x'.repeat(1_001) }))).toBe(
      'too_big:error_message',
    );
  });

  it('refuses a negative size', () => {
    expect(issue(finish({ size_bytes: -1 }))).toBe('too_small:size_bytes');
  });
});
