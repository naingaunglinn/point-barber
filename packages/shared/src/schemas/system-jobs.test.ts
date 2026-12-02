import { describe, expect, it } from 'vitest';

import { systemJobsSchema } from './system-jobs.js';

// add-jobs-panel task 2.3 / 2.4 — the strict answer: no job data, no output, no error text, no id.
describe('systemJobsSchema', () => {
  const valid = {
    items: [{ name: 'email.send', failures_24h: 0, queued: 1 }],
    backups: [{ kind: 'daily', last_success_at: '2026-10-05T03:02:10+06:30' }],
  };

  it('accepts members left out and refuses null', () => {
    expect(systemJobsSchema.parse(valid)).toEqual(valid);
    expect(
      systemJobsSchema.safeParse({
        ...valid,
        items: [{ name: 'email.send', failures_24h: 0, queued: 0, schedule: null }],
      }).success,
    ).toBe(false);
  });

  it.each(['data', 'output', 'id', 'error'])('refuses a leaked member %s', (member) => {
    const item = { name: 'email.send', failures_24h: 1, queued: 0, [member]: 'aung@point.test' };
    expect(systemJobsSchema.safeParse({ ...valid, items: [item] }).success).toBe(false);
  });

  it('refuses a name outside the catalogue and a backup kind outside the three', () => {
    expect(
      systemJobsSchema.safeParse({
        ...valid,
        items: [{ name: 'test.scratch', failures_24h: 0, queued: 0 }],
      }).success,
    ).toBe(false);
    expect(systemJobsSchema.safeParse({ ...valid, backups: [{ kind: 'restore' }] }).success).toBe(
      false,
    );
  });
});
