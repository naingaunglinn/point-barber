import { AttendanceExceptionType } from '@point/shared';
import type { FlagChipProps } from '@point/ui';

type FlagKey = FlagChipProps['flag'];

// The flag of an attendance exception on a card or a drawer (AD-CMP-06): late, early leave and absent have
// one; INCOMPLETE has none, so it is left out.

const FLAG_OF: Readonly<Record<number, FlagKey>> = {
  [AttendanceExceptionType.LATE]: 'attendance_late',
  [AttendanceExceptionType.EARLY_LEAVE]: 'attendance_early_leave',
  [AttendanceExceptionType.ABSENT]: 'attendance_absent',
};

/** The flags of a list of exception briefs, each with its id for the key. */
export function exceptionFlags(
  briefs: readonly { readonly id: string; readonly exception_type: number }[],
): readonly { readonly id: string; readonly flag: FlagKey }[] {
  return briefs.flatMap(({ id, exception_type: type }) => {
    const flag = FLAG_OF[type];
    return flag === undefined ? [] : [{ id, flag }];
  });
}
