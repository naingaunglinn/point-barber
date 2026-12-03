import { ErrorCode } from '@point/shared';

import type { Actor } from '../../../common/access/actor.js';
import { ProblemException } from '../../../common/http/problem.exception.js';

/**
 * Nobody changes their own pay (P5-RULE-18 extended · owner, 20/Nov/2026, relayed by Dev 1 in #40
 * comment 7028736008): 422 `self_action` when the acting user's employee record is `employeeId`. It runs
 * after the 404 and before the payroll lock; shared by the salary set / end / withdraw and the shares PUT.
 */
export function assertNotSelf(actor: Actor, employeeId: string): void {
  if (actor.employee_id === employeeId) throw new ProblemException(ErrorCode.SELF_ACTION, 422);
}
