import { Body, type PipeTransform } from '@nestjs/common';
import { CATALOGUE_CODE_PREFIX, ErrorCode } from '@point/shared';
import type { z } from 'zod';

import { ProblemException } from '../../../common/http/problem.exception.js';
import { toFieldErrors } from '../../../common/http/zod-issues.js';

// The body pipe of the attendance writes (add-attendance-records proposal reading 5, Part 5 §16): a required reason
// or note that is missing or blank carries the catalogue code `reason_required` on its member in the schema, and
// the answer is the problem 400 `reason_required` with that member in `errors[]`. Every other failure — a reason
// above 1,000 characters included — is 400 `validation` with one item per failed field, as `ZBody` answers it.
const REASON_REQUIRED_MESSAGE = `${CATALOGUE_CODE_PREFIX}${ErrorCode.REASON_REQUIRED}`;

class ReasonRequiredPipe<S extends z.ZodType> implements PipeTransform<unknown, z.infer<S>> {
  constructor(private readonly schema: S) {}

  transform(value: unknown): z.infer<S> {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    const missing = result.error.issues.filter(
      (issue) => issue.message === REASON_REQUIRED_MESSAGE,
    );
    if (missing.length > 0) {
      throw new ProblemException(ErrorCode.REASON_REQUIRED, 400, {
        errors: toFieldErrors(missing),
      });
    }
    throw new ProblemException(ErrorCode.VALIDATION, 400, {
      errors: toFieldErrors(result.error.issues),
    });
  }
}

/** The request body, parsed by `schema`, with the missing-or-blank-reason rule above. */
export const ZReasonBody = (schema: z.ZodType): ParameterDecorator =>
  Body(new ReasonRequiredPipe(schema));
