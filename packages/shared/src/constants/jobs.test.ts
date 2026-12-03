import { describe, expect, it } from 'vitest';

import { JOB_CATALOGUE, JOB_NAMES, isJobName } from './jobs.js';

// add-jobs-panel task 1.1 — "The job catalogue is the ADR-002 table and marks the dead letters" and
// "Each item shows the schedule of the ADR-002 table".
describe('add-jobs-panel · JOB_CATALOGUE (ADR-002)', () => {
  it('lists the 18 names in ADR-002 table order', () => {
    expect(JOB_NAMES).toStrictEqual([
      'shifts.generate',
      'booking.noshow_alarm',
      'booking.noshow_autocancel',
      'attendance.detect_exceptions',
      'closing.month_end_must_return',
      'stock.reconcile_levels',
      'notifications.purge',
      'backup.watchdog',
      'uploads.purge',
      'exports.purge',
      'integrity.check_weekly',
      'auth.cleanup',
      'site.revalidate',
      'receipt.render',
      'export.run',
      'import.run',
      'sync.code_tables',
      'email.send',
    ]);
    expect(Object.keys(JOB_CATALOGUE)).toHaveLength(18);
  });

  it('holds the cron values of the table, and none for the other eight', () => {
    const crons = Object.fromEntries(
      JOB_NAMES.filter((name) => JOB_CATALOGUE[name].cron.length > 0).map((name) => [
        name,
        JOB_CATALOGUE[name].cron.join(' | '),
      ]),
    );
    expect(crons).toStrictEqual({
      'shifts.generate': '30 0 * * *',
      'attendance.detect_exceptions': '*/15 * * * * | 55 23 * * *',
      'closing.month_end_must_return': '0 1 * * *',
      'stock.reconcile_levels': '30 1 * * *',
      'notifications.purge': '0 2 * * *',
      'backup.watchdog': '0 6 * * *',
      'uploads.purge': '0 * * * *',
      'exports.purge': '0 * * * *',
      'integrity.check_weekly': '0 5 * * 1',
      'auth.cleanup': '0 * * * *',
    });
  });

  it('marks 13 dead letters true and 5 false', () => {
    const flags = JOB_NAMES.map((name) => JOB_CATALOGUE[name].dead_letter);
    expect(flags.filter(Boolean)).toHaveLength(13);
    expect(flags.filter((flag) => !flag)).toHaveLength(5);
    expect(JOB_NAMES.filter((name) => !JOB_CATALOGUE[name].dead_letter).sort()).toStrictEqual([
      'auth.cleanup',
      'email.send',
      'export.run',
      'import.run',
      'site.revalidate',
    ]);
  });

  it('isJobName tells a catalogue name from another', () => {
    expect(isJobName('email.send')).toBe(true);
    expect(isJobName('test.scratch')).toBe(false);
  });
});
