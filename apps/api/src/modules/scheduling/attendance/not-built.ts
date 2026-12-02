import { ErrorCode } from '@point/shared';

import { ProblemException } from '../../../common/http/problem.exception.js';

// add-attendance-records task 2.1 — the eleven routes of P5.ATR.01 – 09 and P5.EXC.01 – 02 are declared first, with
// the access decorators of design D1, so their permission rules are reviewed once and pinned by the access tests.
// The reads of part A2 are built; the writes (A3), the summary and the "who is in" read (A5) and the resolution (A5)
// answer as an unknown route (404 `not_found`, `context.not_built` = the part) until their part lands. A framework
// 501 would reach the error reporter as an unhandled error; a 404 does not.

/** The body of a declared route whose part has not landed. */
export function notBuilt(part: string): never {
  throw new ProblemException(ErrorCode.NOT_FOUND, 404, { context: { not_built: part } });
}
