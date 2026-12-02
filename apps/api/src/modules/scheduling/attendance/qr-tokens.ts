import { randomBytes } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import { type AttendanceQr, ErrorCode, QR_HISTORY_MAX, toMmtIso } from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { AppConfig } from '../../../common/config/config.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid, uuidV7 } from '../../../common/http/uuid-v7.js';
import { DisplayNames } from '../../people/index.js';
import {
  type QrTokenLookup,
  type QrTokenRow,
  QrTokensRepository,
} from '../repositories/qr-tokens.repository.js';

// The branch attendance QR tokens (P5.QR.01 – 03 · P5-RULE-17 · add-attendance-clock design D1 / D2).
// A token is 32 bytes from the CSPRNG, base64url without padding — 43 characters (CG-SEC-06). It is
// static: nothing rotates it on a timer (D-ATT-01). The value is returned to whom `attendance_qr.view⁺`
// covers the branch and is never logged, audited or listed in the history (D8); `qr_payload` is built
// on read from APP_ORIGIN and never stored.

/** 32 random bytes — the token's entropy (P5-RULE-17). */
const TOKEN_BYTES = 32;

/** What `issue` and `revoke` did to the branch's active token. */
export interface IssueResult {
  /** The token just created. */
  readonly id: string;
}

@Injectable()
export class QrTokens {
  constructor(
    private readonly repository: QrTokensRepository,
    private readonly names: DisplayNames,
    private readonly config: AppConfig,
    private readonly clock: Clock,
  ) {}

  /** The branch's `AttendanceQr`, or 404 `not_found` for an id that is no branch. */
  async read(db: Tx, branchId: string): Promise<AttendanceQr> {
    if (!(await this.exists(db, branchId))) throw notFound();
    return this.view(db, branchId);
  }

  /** The `AttendanceQr` of a branch known to exist (the transaction's own writes included). */
  async view(db: Tx, branchId: string): Promise<AttendanceQr> {
    const [active, history] = await Promise.all([
      this.repository.activeOf(db, branchId),
      this.repository.history(db, branchId, QR_HISTORY_MAX),
    ]);
    const userIds = [active, ...history].flatMap((row) =>
      row === null
        ? []
        : [
            row.created_by_user_id,
            ...(row.revoked_by_user_id === null ? [] : [row.revoked_by_user_id]),
          ],
    );
    const names = await this.names.ofUsers(userIds, await this.names.callerLocale());
    const ref = (userId: string) => ({ user_id: userId, display_name: names.get(userId) ?? '' });
    return {
      branch_id: branchId,
      active:
        active === null
          ? null
          : {
              id: active.id,
              token: active.token,
              qr_payload: `${this.config.env.APP_ORIGIN}/clock?t=${active.token}`,
              created_at: toMmtIso(active.created_at),
              created_by: ref(active.created_by_user_id),
            },
      history: history.map((row) => ({
        id: row.id,
        created_at: toMmtIso(row.created_at),
        created_by: ref(row.created_by_user_id),
        revoked_at: row.revoked_at === null ? null : toMmtIso(row.revoked_at),
        revoked_by: row.revoked_by_user_id === null ? null : ref(row.revoked_by_user_id),
      })),
    };
  }

  /**
   * Issues a token: the branch row is locked, the active token (if any) is revoked by `actor` and a new
   * one is inserted, in the caller's transaction (design D2). 404 for an id that is no branch.
   */
  async issue(tx: Tx, branchId: string, actor: string): Promise<IssueResult> {
    if (!isUuid(branchId) || !(await this.repository.lockBranch(tx, branchId))) throw notFound();
    const now = this.clock.now();
    await this.repository.revokeActive(tx, branchId, actor, now);
    const id = uuidV7(now.getTime());
    await this.repository.insert(tx, {
      id,
      branch_id: branchId,
      token: randomBytes(TOKEN_BYTES).toString('base64url'),
      created_by_user_id: actor,
      created_at: now,
    });
    return { id };
  }

  /**
   * Revokes the active token without a replacement and answers its id; null when the branch has none
   * (nothing is written — the caller skips the audit row). 404 for an id that is no branch.
   */
  async revoke(tx: Tx, branchId: string, actor: string): Promise<IssueResult | null> {
    if (!isUuid(branchId) || !(await this.repository.lockBranch(tx, branchId))) throw notFound();
    const active = await this.repository.activeOf(tx, branchId);
    if (active === null) return null;
    await this.repository.revokeActive(tx, branchId, actor, this.clock.now());
    return { id: active.id };
  }

  /** A token by its value, active or revoked — the clock-in's step 2 (design D3). */
  findByToken(db: Tx, token: string): Promise<QrTokenLookup | null> {
    return this.repository.findByToken(db, token);
  }

  /** The branch's active token, or null. */
  activeOf(db: Tx, branchId: string): Promise<QrTokenRow | null> {
    return this.repository.activeOf(db, branchId);
  }

  private async exists(db: Tx, branchId: string): Promise<boolean> {
    return isUuid(branchId) && (await this.repository.branchExists(db, branchId));
  }
}

const notFound = () => new ProblemException(ErrorCode.NOT_FOUND, 404);
