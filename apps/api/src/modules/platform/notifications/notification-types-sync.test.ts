import type { CatalogueRow } from '@point/shared';
import { describe, expect, it } from 'vitest';

import type { NotificationTypeRow } from '../repositories/notification-types.repository.js';
import { planTypeSync } from './notification-types-sync.js';

// add-notifications-inbox task 1.7 — the plan of the "notification types" sync step (design D3 ·
// P8-RULE-02 · D-NTF-03): new codes enabled, the admin's `enabled` kept, a mandatory type forced on,
// a removed code archived, a returning code restored, and a second run that changes nothing.
const NOW = new Date('2026-10-05T10:00:00+06:30');
const entry = (code: string, rest: Partial<CatalogueRow> = {}): CatalogueRow => ({
  code,
  category: 1,
  mandatory: false,
  recipient_rule: 3,
  exclude_actor: true,
  template_key: `notification.${code}`,
  link_pattern: null,
  toast: false,
  emitted_by: 'test',
  ...rest,
});
const stored = (code: string, rest: Partial<NotificationTypeRow> = {}): NotificationTypeRow => ({
  id: `id-${code}`,
  code,
  category: 1,
  is_mandatory: false,
  enabled: true,
  default_recipient_rule: 3,
  archived_at: null,
  ...rest,
});

describe('planTypeSync', () => {
  it('inserts a new code enabled, following the file', () => {
    const plan = planTypeSync(
      [],
      [entry('job.failed', { category: 6, mandatory: true, recipient_rule: 1 })],
      NOW,
    );
    expect(plan.inserts).toStrictEqual([
      {
        code: 'job.failed',
        category: 6,
        is_mandatory: true,
        enabled: true,
        default_recipient_rule: 1,
      },
    ]);
  });

  it('keeps the enabled choice when only toast changes; a second run changes nothing', () => {
    const plan = planTypeSync(
      [stored('booking.new', { enabled: false })],
      [entry('booking.new', { toast: true })],
      NOW,
    );
    expect(plan).toStrictEqual({ inserts: [], updates: [] });
  });

  it('forces a type that becomes mandatory on', () => {
    const plan = planTypeSync(
      [stored('booking.new', { enabled: false })],
      [entry('booking.new', { mandatory: true })],
      NOW,
    );
    expect(plan.updates).toStrictEqual([
      { id: 'id-booking.new', change: { is_mandatory: true, enabled: true } },
    ]);
  });

  it('archives a removed code and restores it when it comes back, enabled as it was', () => {
    const removed = planTypeSync([stored('booking.new', { enabled: false })], [], NOW);
    expect(removed.updates).toStrictEqual([{ id: 'id-booking.new', change: { archived_at: NOW } }]);
    const back = planTypeSync(
      [stored('booking.new', { enabled: false, archived_at: NOW })],
      [entry('booking.new')],
      NOW,
    );
    expect(back.updates).toStrictEqual([{ id: 'id-booking.new', change: { archived_at: null } }]);
  });

  it('does not archive twice', () => {
    expect(planTypeSync([stored('old', { archived_at: NOW })], [], NOW).updates).toStrictEqual([]);
  });
});
