import { Body, type PipeTransform } from '@nestjs/common';
import { ErrorCode } from '@point/shared';
import type { z } from 'zod';

import { ProblemException } from '../../../common/http/problem.exception.js';
import { toFieldErrors } from '../../../common/http/zod-issues.js';

// The body pipe of the receivable writes (spec "The issue body is validated…", D11): a reason that is
// missing, null or blank is 400 `reason_required` (AD-RSN-02); every other failure — including a reason
// above 1,000 characters — is 400 `validation` with one item per field, as `ZBody` answers it.
class ReasonRequiredPipe<S extends z.ZodType> implements PipeTransform<unknown, z.infer<S>> {
  constructor(private readonly schema: S) {}

  transform(value: unknown): z.infer<S> {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    const blankReason = result.error.issues.some(
      (issue) =>
        issue.path[0] === 'reason' && (issue.code === 'too_small' || issue.code === 'invalid_type'),
    );
    if (blankReason) throw new ProblemException(ErrorCode.REASON_REQUIRED, 400);
    throw new ProblemException(ErrorCode.VALIDATION, 400, {
      errors: toFieldErrors(result.error.issues),
    });
  }
}

/** The request body, parsed by `schema`, with the blank-reason rule above. */
export const ZReasonBody = (schema: z.ZodType): ParameterDecorator =>
  Body(new ReasonRequiredPipe(schema));
