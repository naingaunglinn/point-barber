import { describe, expect, it, vi } from 'vitest';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type { PeopleDirectory } from '../../people/index.js';
import type { Notifications, RecipientDirectory } from '../../platform/index.js';
import { AlarmRecipients } from './alarm-recipients.js';

// add-booking-noshow task 4.1 (tests first) — `AlarmRecipients.forBooking` over #18's `Notifications.branchManagers`
// (owner #2 · P3-RULE-08 · P8-RULE-02 · design D7). BK-SU is Ko Aung's booking at B3 on 05/Oct/2026: the alarm goes to
// Ko Aung (the barber), Ma Hnin (branch manager) and U Kyaw Zin (company scope with an open B3 assignment), not to Ko Min
// or Ko Zaw (no `booking.update` there). The resolver itself is #18's; these tests pin what this change adds.
const TX = {} as unknown as Tx;
const U = {
  koAung: '0199a3f2-0000-7000-8000-00000000a001',
  maHnin: '0199a3f2-0000-7000-8000-00000000a002',
  kyawZin: '0199a3f2-0000-7000-8000-00000000a003',
  koMin: '0199a3f2-0000-7000-8000-00000000a004',
  koZaw: '0199a3f2-0000-7000-8000-00000000a005',
};
const BK_SU = {
  branch_id: '0199a3f2-0000-7000-8000-0000000000b3',
  booked_employee_id: '0199a3f2-0000-7000-8000-0000000000e4',
  business_date: '2026-10-05',
};

function setup(opts: { managers: string[]; barberUser?: string | null; eligible?: string[] }) {
  const branchManagers = vi.fn((..._args: unknown[]) => Promise.resolve(opts.managers));
  const userIdOfEmployee = vi.fn(() =>
    Promise.resolve(opts.barberUser === undefined ? U.koAung : opts.barberUser),
  );
  const signInEligible = vi.fn((_tx: Tx, ids: readonly string[]) =>
    Promise.resolve(opts.eligible ?? [...ids]),
  );
  const recipients = new AlarmRecipients(
    { branchManagers } as unknown as Notifications,
    { userIdOfEmployee } as unknown as PeopleDirectory,
    { get: () => ({ signInEligible }) } as unknown as RecipientDirectory,
  );
  return { recipients, branchManagers, userIdOfEmployee, signInEligible };
}

describe('AlarmRecipients.forBooking', () => {
  it('BK-SU → Ko Aung, Ma Hnin and U Kyaw Zin; not Ko Min, not Ko Zaw', async () => {
    const { recipients, branchManagers } = setup({ managers: [U.maHnin, U.kyawZin] });
    const ids = await recipients.forBooking(TX, BK_SU);
    expect(ids).toStrictEqual([U.koAung, U.maHnin, U.kyawZin]);
    expect(ids).not.toContain(U.koMin);
    expect(ids).not.toContain(U.koZaw);
    expect(branchManagers).toHaveBeenCalledWith(TX, {
      related_code: 'booking.update',
      branch_id: BK_SU.branch_id,
      on_date: '2026-10-05',
    });
  });

  it("U Kyaw Zin's B3 assignment ended 04/Oct → Ko Aung and Ma Hnin only", async () => {
    const { recipients } = setup({ managers: [U.maHnin] });
    expect(await recipients.forBooking(TX, BK_SU)).toStrictEqual([U.koAung, U.maHnin]);
  });

  it('leaves out a barber whose user is DISABLED (the sign-in test of #18 answers none)', async () => {
    const { recipients, signInEligible } = setup({
      managers: [U.maHnin, U.kyawZin],
      eligible: [],
    });
    expect(await recipients.forBooking(TX, BK_SU)).toStrictEqual([U.maHnin, U.kyawZin]);
    expect(signInEligible).toHaveBeenCalledWith(TX, [U.koAung]);
  });

  it('leaves out a barber with no user, and asks no sign-in question for none', async () => {
    const { recipients, signInEligible } = setup({ managers: [U.maHnin], barberUser: null });
    expect(await recipients.forBooking(TX, BK_SU)).toStrictEqual([U.maHnin]);
    expect(signInEligible).not.toHaveBeenCalled();
  });

  it('names each user once when the barber is also a manager', async () => {
    const { recipients } = setup({ managers: [U.koAung, U.maHnin, U.maHnin] });
    expect(await recipients.forBooking(TX, BK_SU)).toStrictEqual([U.koAung, U.maHnin]);
  });

  it('returns the barber alone when nobody manages the branch that day', async () => {
    const { recipients } = setup({ managers: [] });
    expect(await recipients.forBooking(TX, BK_SU)).toStrictEqual([U.koAung]);
  });
});
