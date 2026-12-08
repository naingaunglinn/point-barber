import { describe, expect, it } from 'vitest';

import {
  DELIVER_TO_INACTIVE,
  NOTIFICATION_RETENTION_DAYS,
  OCCURRENCE_MAX_LENGTH,
  PURGE_BATCH_SIZE,
} from './notifications.js';

// add-notifications-inbox task 1.4 / 6.10 — the fixed values of the inbox (CG-ARCH-09): 90 days kept, 5,000
// rows per purge batch, 120 characters of occurrence, `account.deactivated` the one type delivered to a user
// who can no longer sign in.
describe('add-notifications-inbox · constants', () => {
  it('pins the values the spec names', () => {
    expect([NOTIFICATION_RETENTION_DAYS, PURGE_BATCH_SIZE, OCCURRENCE_MAX_LENGTH]).toStrictEqual([
      90, 5000, 120,
    ]);
    expect(DELIVER_TO_INACTIVE).toStrictEqual(['account.deactivated']);
  });
});
