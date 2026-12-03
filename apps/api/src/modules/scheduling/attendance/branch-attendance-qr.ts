import { Injectable } from '@nestjs/common';
import { type AttendanceQr, type AttendanceQrRevokeBody, ErrorCode } from '@point/shared';

import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { Audit } from '../../platform/index.js';
import { QrTokens } from './qr-tokens.js';

// P5.QR.01 – 03 — the branch's attendance QR (P5-RULE-17 · add-attendance-clock design D2). The access
// guard has checked the code and the branch scope; here one transaction per write, one audit row per
// change. The audit row names the token by `id` and the branch, never by value (API-AUD-01 · D8).

export const ATTENDANCE_QR_ISSUE = 'attendance_qr.issue';
export const ATTENDANCE_QR_REVOKE = 'attendance_qr.revoke';

const ENTITY = 'branch_attendance_qr_tokens';

@Injectable()
export class BranchAttendanceQr {
  constructor(
    private readonly tokens: QrTokens,
    private readonly runner: TransactionRunner,
    private readonly audit: Audit,
    private readonly prisma: PrismaService,
  ) {}

  /** P5.QR.01 — the active token with its poster address, and the history without values. */
  read(branchId: string): Promise<AttendanceQr> {
    return this.tokens.read(this.prisma, branchId);
  }

  /** P5.QR.02 — issue or regenerate; the old token is revoked in the same transaction. */
  issue(branchId: string): Promise<AttendanceQr> {
    const actor = callerUserId();
    return this.runner.run(async (tx) => {
      const { id } = await this.tokens.issue(tx, branchId, actor);
      await this.audit.emit({
        action: ATTENDANCE_QR_ISSUE,
        entity_type: ENTITY,
        entity_id: id,
        branch_id: branchId,
        after: { id, branch_id: branchId },
      });
      return this.tokens.view(tx, branchId);
    });
  }

  /** P5.QR.03 — revoke without replacement; a repeat writes nothing and answers the current state. */
  revoke(branchId: string, body: AttendanceQrRevokeBody): Promise<AttendanceQr> {
    const actor = callerUserId();
    return this.runner.run(async (tx) => {
      const revoked = await this.tokens.revoke(tx, branchId, actor);
      if (revoked === null) {
        this.audit.skip();
      } else {
        const reason = body.reason?.trim() ?? '';
        await this.audit.emit({
          action: ATTENDANCE_QR_REVOKE,
          entity_type: ENTITY,
          entity_id: revoked.id,
          branch_id: branchId,
          after: { id: revoked.id, branch_id: branchId },
          reason: reason === '' ? null : reason,
        });
      }
      return this.tokens.view(tx, branchId);
    });
  }
}

function callerUserId(): string {
  const userId = RequestContext.current()?.user_id;
  if (userId === undefined) throw new ProblemException(ErrorCode.UNAUTHENTICATED, 401);
  return userId;
}
