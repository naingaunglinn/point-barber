import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { referenceTargets, targetOf } from './reference-targets.js';

// add-jobs-panel task 4.3 — REFERENCE_TARGETS follows the Prisma datamodel (design D7 · JP8): every model
// that has an `id`, plus `site` and `uploads`, minus `exports` and (for audit and notifications) the type
// `notifications`. A new table is followed without a code change; a renamed one fails here.
const schema = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../../db/schema.prisma'),
  'utf8',
);
const modelsWithId = [...schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)]
  .filter(([, , body]) => /^ {2}id\s+String\s.*@id/m.test(body ?? ''))
  .map(([, name]) => String(name));

describe('add-jobs-panel · the reference map', () => {
  const targets = referenceTargets(modelsWithId);

  it('has every model with an id (exports too), site and uploads', () => {
    expect(modelsWithId.length).toBeGreaterThan(80);
    for (const model of modelsWithId) expect(targets.get(model), model).toBe(model);
    expect(targets.get('site')).toBe('companies');
    expect(targets.get('uploads')).toBe('users');
    expect(targets.get('exports')).toBe('exports');
    expect(targets.size).toBe(modelsWithId.length + 2);
  });

  it('does not follow a notifications pointer of audit_events or notifications, but of attachments', () => {
    expect(targetOf(targets, 'audit_events', 'notifications')).toBeUndefined();
    expect(targetOf(targets, 'notifications', 'notifications')).toBeUndefined();
    expect(targetOf(targets, 'audit_events', 'bookings')).toBe('bookings');
    expect(targetOf(targets, 'attachments', 'exports')).toBe('exports');
  });
});
