import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { type FreshDatabase, freshDatabase } from './helpers/databases.js';

// add-backup-restore task 1.6 — spec "The backup container has its own read-only database role…" (P8-RULE-09
// · CG-OBS-03 · design D3): the migrate step `backup role` creates `point_backup` once, with the password of
// POINT_BACKUP_DB_PASSWORD; the role reads (`users`, `audit_events`, `pgboss.job`, a `pg_dump -Fc` that lists a
// pgboss table) and writes nothing (42501). The password is set again on every run. The role belongs to the
// server, not to one database, so the file puts the password back at the end.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const password = process.env.POINT_BACKUP_DB_PASSWORD ?? '';
const CHANGED = 'backup_changed_ci';
let db: FreshDatabase;

function migrate(withPassword: string): { status: number | null; output: string } {
  const run = spawnSync(process.execPath, [join(root, 'db/scripts/migrate.mjs')], {
    cwd: root,
    env: {
      ...process.env,
      MIGRATE_DATABASE_URL: db.ownerUrl,
      POINT_BACKUP_DB_PASSWORD: withPassword,
    },
    encoding: 'utf8',
  });
  return { status: run.status, output: `${run.stdout}${run.stderr}` };
}

function backupUrl(withPassword: string): URL {
  const url = new URL(db.ownerUrl);
  url.username = 'point_backup';
  url.password = withPassword;
  return url;
}

async function asBackup<T>(
  withPassword: string,
  work: (prisma: PrismaService) => Promise<T>,
): Promise<T> {
  const prisma = new PrismaService({
    env: { DATABASE_URL: backupUrl(withPassword).toString() },
  } as never);
  try {
    return await work(prisma);
  } finally {
    await prisma.$disconnect();
  }
}

beforeAll(async () => {
  if (password === '') throw new Error('POINT_BACKUP_DB_PASSWORD is required for this test');
  db = await freshDatabase();
});
afterAll(async () => {
  migrate(password);
  await db.drop();
});

describe('add-backup-restore · The backup container has its own read-only database role', () => {
  it('Scenario: the step runs twice and leaves one role; the password never reaches the output', async () => {
    const first = migrate(password);
    const second = migrate(password);
    expect([first.status, second.status]).toStrictEqual([0, 0]);
    expect(`${first.output}${second.output}`).not.toContain(password);
    const owner = new PrismaService({ env: { DATABASE_URL: db.ownerUrl } } as never);
    try {
      const roles = await owner.$queryRaw<{ n: bigint }[]>`
        SELECT count(*) AS n FROM pg_roles WHERE rolname = 'point_backup'`;
      expect(Number(roles[0]?.n)).toBe(1);
    } finally {
      await owner.$disconnect();
    }
  });

  it('Scenario: the role reads users, audit_events and pgboss.job', async () => {
    await asBackup(password, async (prisma) => {
      await expect(prisma.$queryRaw`SELECT count(*) FROM users`).resolves.toBeDefined();
      await expect(prisma.$queryRaw`SELECT count(*) FROM audit_events`).resolves.toBeDefined();
      await expect(prisma.$queryRaw`SELECT count(*) FROM pgboss.job`).resolves.toBeDefined();
    });
  });

  it.each([
    ['INSERT', `INSERT INTO backup_runs (id, kind) VALUES (gen_random_uuid(), 1)`],
    ['UPDATE', `UPDATE users SET status = status`],
    ['CREATE TABLE', `CREATE TABLE point_backup_probe (id int)`],
    ['CREATE DATABASE', `CREATE DATABASE point_backup_probe`],
  ])('Scenario: %s is refused with 42501', async (_name, statement) => {
    await asBackup(password, async (prisma) => {
      await expect(prisma.$executeRawUnsafe(statement)).rejects.toThrow(/42501|permission denied/);
    });
  });

  it('Scenario: pg_dump -Fc as the role exits 0 and lists a pgboss table', () => {
    const dir = mkdtempSync(join(tmpdir(), 'point-backup-role-'));
    try {
      const url = backupUrl(password);
      const file = join(dir, 'probe.dump');
      const env = { ...process.env, PGPASSWORD: password };
      const dump = spawnSync(
        'pg_dump',
        [
          '-Fc',
          '-h',
          url.hostname,
          '-p',
          url.port || '5432',
          '-U',
          'point_backup',
          '-d',
          url.pathname.slice(1),
          '-f',
          file,
        ],
        { env, encoding: 'utf8' },
      );
      expect(dump.status, dump.stderr).toBe(0);
      const list = spawnSync('pg_restore', ['-l', file], { encoding: 'utf8' });
      expect(list.status, list.stderr).toBe(0);
      expect(list.stdout).toMatch(/TABLE pgboss /);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('Scenario: a changed password on the next run logs in, the old one no longer does', async () => {
    const run = migrate(CHANGED);
    expect(run.status).toBe(0);
    expect(run.output).not.toContain(CHANGED);
    await asBackup(CHANGED, async (prisma) => {
      await expect(prisma.$queryRaw`SELECT 1`).resolves.toBeDefined();
    });
    await asBackup(password, async (prisma) => {
      await expect(prisma.$queryRaw`SELECT 1`).rejects.toThrow();
    });
  });
});
