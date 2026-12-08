import { ErrorCode } from '@point/shared';

import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';

/** The caller's employee: the session is the employee, nobody clocks in for a colleague (D-ATT-06). */
export function callerEmployee(): { user_id: string; employee_id: string } {
  const context = RequestContext.current();
  if (context?.user_id === undefined || context.employee_id === undefined) {
    throw new ProblemException(ErrorCode.UNAUTHENTICATED, 401);
  }
  return { user_id: context.user_id, employee_id: context.employee_id };
}

/** The caller's user id: the actor of a re-detection or a write, never null (design D5). */
export function callerUserId(): string {
  const userId = RequestContext.current()?.user_id;
  if (userId === undefined) throw new ProblemException(ErrorCode.UNAUTHENTICATED, 401);
  return userId;
}
