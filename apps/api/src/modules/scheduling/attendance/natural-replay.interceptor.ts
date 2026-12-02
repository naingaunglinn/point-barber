import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import type { Response } from 'express';
import { type Observable, map } from 'rxjs';

import { RequestContext } from '../../../common/http/request-context.js';

// A natural replay (API-IDEM-02 · P5-RULE-13): a clock-in repeated within 120 seconds returns the same record
// with 200 and `Idempotent-Replayed: true`. The endpoint has no `Idempotency-Key` (no `client_request_id`
// column), so `@Idempotent()` does not apply; the service sets the request-context flag the way
// `Idempotency.run` does, and this interceptor turns it into the response, as `IdempotentInterceptor` does.
@Injectable()
export class NaturalReplayInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const res = context.switchToHttp().getResponse<Response>();
    const request = RequestContext.current();
    return next.handle().pipe(
      map((body: unknown) => {
        if (request?.idempotent_replayed === true) {
          res.status(200);
          res.setHeader('Idempotent-Replayed', 'true');
        }
        return body;
      }),
    );
  }
}
