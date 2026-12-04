import { ErrorCode, type FieldError, isZawgyi } from '@point/shared';

import { ProblemException } from './problem.exception.js';

/**
 * The shared Zawgyi check (API-SHAPE-05 · add-employee-management design D3 / D4): text that the detector
 * reads as Zawgyi is refused with 400 `zawgyi_text`, one `errors[]` item per member, in the order the
 * members are given. Run it after the schema passed and before anything is written. A member that is
 * absent, null or blank passes.
 */
export function zawgyiCheck(members: Readonly<Record<string, string | null | undefined>>): void {
  const errors: FieldError[] = Object.entries(members).flatMap(([field, value]) =>
    typeof value === 'string' && value !== '' && isZawgyi(value)
      ? [{ field, code: ErrorCode.ZAWGYI_TEXT }]
      : [],
  );
  if (errors.length > 0) throw new ProblemException(ErrorCode.ZAWGYI_TEXT, 400, { errors });
}
