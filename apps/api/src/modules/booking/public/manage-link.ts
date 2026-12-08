import { Injectable } from '@nestjs/common';
import { ErrorCode } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { hashManageToken, isManageToken } from '../bookings/manage-token.js';
import { BookingsRepository } from '../repositories/bookings.repository.js';

// `ManageLink.resolve` (add-public-booking-modal design D9 · P3.PUB.07 · P3-RULE-10 · D-BKG-11): the booking a manage
// token belongs to. A token that is not 43 base64url characters and a token no booking holds are the same 404 — one
// constructor call, so the two bodies differ only in `request_id` and a 400 never tells a malformed token from an
// unknown one. The problem carries no `instance`, so the token is never echoed. #64 calls the same function before its
// writes.
@Injectable()
export class ManageLink {
  constructor(private readonly bookings: BookingsRepository) {}

  /** The id of the booking, or 404 `not_found`. */
  async resolve(db: Tx, raw: string): Promise<string> {
    const found = isManageToken(raw)
      ? await this.bookings.findByTokenHash(db, hashManageToken(raw))
      : null;
    if (found === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return found.id;
  }
}
