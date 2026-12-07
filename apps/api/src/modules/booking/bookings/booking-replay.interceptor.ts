import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import type { Response } from 'express';
import { type Observable, map } from 'rxjs';

import { RequestContext } from '../../../common/http/request-context.js';

// A replayed create (API-IDEM-03 · P3-RULE-04 #1): the same manage token with the same booking answers 200 with
// `Idempotent-Replayed: true` instead of 201. The create has no `Idempotency-Key` (the manage token is its key), so
// `@Idempotent()` does not apply; the service sets the request-context flag the way `Idempotency.run` does and this
// interceptor turns it into the response.
@Injectable()
export class BookingReplayInterceptor implements NestInterceptor {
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
