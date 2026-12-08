import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Inject,
} from '@nestjs/common';
import { ErrorCode, redactTokenPaths } from '@point/shared';
import type { Request, Response } from 'express';
import type { Logger } from 'pino';

import { AppConfig } from '../config/config.js';
import {
  isBranchCodeTaken,
  isCancelReasonNameTaken,
  isDiscountCodeTaken,
  isCatalogueNameTaken,
  isClientRequestIdConflict,
  isFinishedImmutable,
  isInventoryNameTaken,
  isLeaveOverlap,
  isLeaveTypeNameTaken,
  isPayrollCategoryNameTaken,
  isOptionNameTaken,
  isPaymentMethodTaken,
  isPaymentReferenceConflict,
  isShiftOverlap,
} from '../database/errors.js';
import { LOGGER } from '../logging/logger.js';
import { routePattern } from '../logging/request-log.middleware.js';
import { loggedPath } from '../logging/request-log.js';
import { ErrorReporter, isReported } from '../observability/error-reporter.js';
import { problemBody } from './problem-body.js';
import { ProblemException } from './problem.exception.js';
import { RequestContext } from './request-context.js';

// One filter produces every error body (API-ERR-01 · API-ERR-02 · CG-ERR-02 · design D7):
// RFC 9457 problem details, Content-Type application/problem+json, the request id in the body. An
// answer with status ≥ 500 is a defect and goes to the error reporter as well (add-staging-deploy D9).

interface BodyParserError {
  readonly type: string;
}

const isBodyParserError = (error: unknown): error is BodyParserError =>
  typeof error === 'object' &&
  error !== null &&
  'type' in error &&
  (error.type === 'entity.parse.failed' || error.type === 'entity.too.large');

/** Maps anything thrown to a ProblemException; null = an unexpected failure (500). */
function toProblem(error: unknown): ProblemException | null {
  if (error instanceof ProblemException) return error;
  // Two requests with one Idempotency-Key: the second hit the client_request_id index (CG-DB-12 ·
  // add-foundation-auth-access D14); its transaction is aborted and the retry replays.
  if (isClientRequestIdConflict(error))
    return new ProblemException(ErrorCode.IDEMPOTENCY_IN_PROGRESS, 409);
  // The reference index behind the reference lock (add-walkin-visit-checkout design D9): the other
  // payment's sale is still OPEN when this is reached, so no receipt number is known.
  if (isPaymentReferenceConflict(error))
    return new ProblemException(ErrorCode.DUPLICATE_REFERENCE, 409, {
      context: { receipt_number: null },
    });
  // A branch code the company already has (P1.BR.02 · add-branch-management design D3): the unique
  // index decides, so two simultaneous creates of one code cannot both succeed.
  if (isBranchCodeTaken(error) || isCatalogueNameTaken(error))
    return new ProblemException(ErrorCode.ALREADY_EXISTS, 409);
  // A Myanmar name another non-archived leave type holds (add-leave-types design D5).
  if (isLeaveTypeNameTaken(error)) return new ProblemException(ErrorCode.ALREADY_EXISTS, 409);
  // An option group or value name already held (add-option-services design D4 step 2).
  if (isOptionNameTaken(error)) return new ProblemException(ErrorCode.ALREADY_EXISTS, 409);
  // The same for a cancel reason's Myanmar name (add-booking-cancel-reasons design D6).
  if (isCancelReasonNameTaken(error)) return new ProblemException(ErrorCode.ALREADY_EXISTS, 409);
  // A payroll line category's Myanmar name another non-archived category holds (add-salaries-pay-tab D8).
  if (isPayrollCategoryNameTaken(error)) return new ProblemException(ErrorCode.ALREADY_EXISTS, 409);
  // A code text the company already holds, archived or not (add-discount-codes design D3).
  if (isDiscountCodeTaken(error)) return new ProblemException(ErrorCode.ALREADY_EXISTS, 409);
  // A name, SKU or reason name of the Part 6 masters (add-product-catalogue design D8).
  if (isInventoryNameTaken(error)) return new ProblemException(ErrorCode.ALREADY_EXISTS, 409);
  // A payment method's code or non-archived Myanmar name the company already has (add-payment-methods-admin
  // design D3): the unique indexes decide a race (API-IDEM-05).
  if (isPaymentMethodTaken(error)) return new ProblemException(ErrorCode.ALREADY_EXISTS, 409);
  // Two writers raced into the shift EXCLUDE (D-SCH-02 · Part 2 §13b): the whole transaction rolled back.
  if (isShiftOverlap(error)) return new ProblemException(ErrorCode.SHIFT_OVERLAP, 409);
  // Two writers put overlapping leaves of one employee in (P2-RULE-09 · add-leave-requests design D5).
  if (isLeaveOverlap(error)) return new ProblemException(ErrorCode.LEAVE_OVERLAP, 409);
  // The second wall (add-walkin-visit-checkout design D9): a finished record reached its guard trigger.
  if (isFinishedImmutable(error)) return new ProblemException(ErrorCode.LOCKED, 423);
  // The JSON body could not be read: unparseable or above the 1 MB limit (design D7, reading 5).
  if (isBodyParserError(error))
    return new ProblemException(ErrorCode.VALIDATION, 400, { errors: [] });
  if (error instanceof HttpException) {
    // The Express adapter turns the parser's SyntaxError (unparseable JSON) and a URIError (a path
    // with a bad percent-encoding) into a plain 400 before the filter sees them. Application code
    // throws only ProblemException, so a framework 400 always means "the request could not be read".
    if (error.getStatus() === 400)
      return new ProblemException(ErrorCode.VALIDATION, 400, { errors: [] });
    // The framework's "route not found" (an unknown path, or an undefined method on a known path).
    if (error.getStatus() === 404) return new ProblemException(ErrorCode.NOT_FOUND, 404);
  }
  return null;
}

@Catch()
export class ProblemFilter implements ExceptionFilter {
  constructor(
    private readonly config: AppConfig,
    private readonly reporter: ErrorReporter,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  catch(error: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const requestId =
      RequestContext.current()?.request_id ?? String(res.getHeader('X-Request-Id') ?? '');

    // No endpoint should reach the guard triggers — the state checks come first (design D9).
    if (isFinishedImmutable(error))
      this.log.error(
        { request_id: requestId, err: error },
        'finished record reached its guard trigger',
      );
    let problem = toProblem(error);
    if (problem === null) {
      // Logged with its stack; the client gets only the request id and no detail (D7 · API-ERR-02).
      this.log.error({ request_id: requestId, err: error, method: req.method }, 'unhandled error');
      problem = new ProblemException(ErrorCode.INTERNAL_ERROR, 500);
    }
    if (isReported(problem.status)) {
      this.reporter.capture(
        error,
        { request_id: requestId },
        {
          // The route pattern of a matched request, else its bare path; a token route reports `***` either way
          // (add-public-booking-modal design D10 · spec "An error report from a token route").
          url: new URL(
            redactTokenPaths(loggedPath(routePattern(req), req.originalUrl)),
            this.config.env.APP_ORIGIN,
          ).href,
          method: req.method,
        },
      );
    }

    const body = problemBody(this.config.env.SITE_ORIGIN, problem, requestId);
    const { headers } = problem.options;
    for (const [name, value] of Object.entries(headers ?? {})) res.setHeader(name, value);
    res.status(problem.status).type('application/problem+json').send(JSON.stringify(body));
  }
}
