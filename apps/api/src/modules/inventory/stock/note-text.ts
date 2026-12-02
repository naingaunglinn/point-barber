import { ErrorCode, type FieldError, isZawgyi } from '@point/shared';

import { ProblemException } from '../../../common/http/problem.exception.js';

/**
 * A usage or adjustment note typed with a Zawgyi keyboard is refused, after the schema passed and before
 * anything is written (API-SHAPE-05 · AD-FORM-13: 400 `zawgyi_text` with the member in `errors[]`).
 */
export function assertNoteIsUnicode(note: string | null | undefined): void {
  if (typeof note !== 'string' || !isZawgyi(note)) return;
  const errors: FieldError[] = [{ field: 'note', code: ErrorCode.ZAWGYI_TEXT }];
  throw new ProblemException(ErrorCode.ZAWGYI_TEXT, 400, { errors });
}
