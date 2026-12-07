import { describe, expect, it } from 'vitest';

import { approverRecipients } from './leave-recipients.js';

// add-leave-requests task 4.2 — the recipient computation of design D9.
describe('approverRecipients', () => {
  it('joins the branches once each', () => {
    expect(
      approverRecipients(
        [
          ['hnin', 'kyaw'],
          ['kyaw', 'zaw'],
        ],
        'aung',
        null,
      ),
    ).toStrictEqual(['hnin', 'kyaw', 'zaw']);
  });

  it('leaves out the employee’s own user and the actor', () => {
    expect(approverRecipients([['hnin', 'kyaw']], 'hnin', null)).toStrictEqual(['kyaw']);
    expect(approverRecipients([['hnin', 'kyaw']], 'aung', 'hnin')).toStrictEqual(['kyaw']);
  });

  it('is empty for no branch or no approver', () => {
    expect(approverRecipients([], 'aung', null)).toStrictEqual([]);
    expect(approverRecipients([[]], 'aung', null)).toStrictEqual([]);
  });
});
