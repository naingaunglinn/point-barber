import { ErrorCode } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { ProblemException } from '../../../common/http/problem.exception.js';
import { assertNotSelf } from './assert-not-self.js';

const actor = { user_id: 'u-1', employee_id: 'e-kyaw-zin' };

describe('assertNotSelf', () => {
  it('refuses the own employee id with 422 self_action', () => {
    let thrown: unknown;
    try {
      assertNotSelf(actor, 'e-kyaw-zin');
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(ProblemException);
    expect((thrown as ProblemException).code).toBe(ErrorCode.SELF_ACTION);
    expect((thrown as ProblemException).status).toBe(422);
  });

  it('lets another employee through', () => {
    expect(() => assertNotSelf(actor, 'e-ko-min')).not.toThrow();
  });
});
