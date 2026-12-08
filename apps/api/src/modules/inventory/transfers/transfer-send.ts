import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  MovementType,
  ProductStatus,
  ReceiverType,
  type StockTransferWithWarnings,
  StockTransferStatus,
  type TransferSend as TransferSendBody,
  type WarningDto,
  toMmtIso,
} from '@point/shared';

import type { Actor } from '../../../common/access/actor.js';
import type { GrantSet } from '../../../common/access/grant-set.js';
import { Clock } from '../../../common/clock/clock.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { Audit } from '../../platform/index.js';
import { type TransferRow, TransfersRepository } from '../repositories/transfers.repository.js';
import { StockLedger } from '../stock/stock-ledger.js';
import { TransferChecks, assertFresh, invalidTransition } from './transfer-checks.js';
import { TransferDtos } from './transfer-dtos.js';
import { TransferEvents } from './transfer-notifier.js';
import { TRANSFER_ENTITY } from './transfer-writes.js';

// P6.TRF.07 — Send (add-stock-transfers design D3 · D6 · P6-RULE-02 / 03 / 09 / 12 · owner D5 · TR2 ★): the transfer
// row `FOR UPDATE` first, then `StockLedger.lock` (the sending branch × each line's product, sorted), then the
// checks, then one TRANSFER_OUT per line. Below zero is never refused; a repeat by state answers 200 and writes nothing.

export const TRANSFER_SEND = 'transfer.send';

@Injectable()
export class TransferSend {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly repository: TransfersRepository,
    private readonly ledger: StockLedger,
    private readonly checks: TransferChecks,
    private readonly dtos: TransferDtos,
    private readonly audit: Audit,
    private readonly clock: Clock,
    private readonly events: TransferEvents,
  ) {}

  send(
    id: string,
    body: TransferSendBody,
    actor: Actor,
    grants: GrantSet,
  ): Promise<StockTransferWithWarnings> {
    return this.runner.run(async (tx) => {
      const stored = isUuid(id) ? await this.repository.lock(tx, id) : null;
      if (stored === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      // A repeat by state: no stale check, no level lock, no audit row (P6-RULE-12).
      if (
        stored.status === StockTransferStatus.SENT ||
        stored.status === StockTransferStatus.RECEIVED
      ) {
        this.audit.skip();
        return { ...(await this.dtos.detail(tx, stored, actor, grants)), warnings: [] };
      }
      if (stored.status !== StockTransferStatus.DRAFT) throw invalidTransition(stored);
      assertFresh(stored.updated_at, body.expected_updated_at);

      const lines = await this.repository.items(tx, id);
      const levels = await this.ledger.lock(
        tx,
        lines.map((line) => ({ branch_id: stored.from_branch_id, product_id: line.product_id })),
      );
      if (stored.receiver_type === ReceiverType.EMPLOYEE && stored.receiver_employee_id !== null) {
        await this.checks.receiver(tx, stored.receiver_employee_id, stored.to_branch_id);
      }
      // Defensive: #55 refuses the archive of a product on a DRAFT, so no line reaches here archived.
      if (levels.some((level) => level.product_archived_at !== null)) {
        throw new ProblemException(ErrorCode.PRODUCT_ARCHIVED, 422);
      }

      const at = this.clock.now();
      const posted = await this.ledger.post(
        tx,
        actor.user_id,
        lines.map((line) => ({
          branch_id: stored.from_branch_id,
          product_id: line.product_id,
          movement_type: MovementType.TRANSFER_OUT,
          quantity_delta: -line.quantity_sent,
          ref: { stock_transfer_item_id: line.id },
          occurred_at: at,
        })),
      );
      await this.repository.update(tx, id, {
        status: StockTransferStatus.SENT,
        sent_at: at,
        sent_by_user_id: actor.user_id,
        updated_at: at,
      });
      const row = await this.sent(tx, id);
      await this.events.sent(tx, row, lines.length, actor.user_id);
      const inactive: WarningDto[] = levels
        .filter((level) => level.product_status === ProductStatus.INACTIVE)
        .map((level) => ({ code: 'inactive_product', params: { product_id: level.product_id } }));
      await this.audit.emit({
        action: TRANSFER_SEND,
        entity_type: TRANSFER_ENTITY,
        entity_id: id,
        branch_id: row.from_branch_id,
        before: { status: stored.status },
        after: { status: row.status, sent_at: toMmtIso(at), line_count: lines.length },
      });
      return {
        ...(await this.dtos.detail(tx, row, actor, grants)),
        warnings: [...posted.warnings, ...inactive],
      };
    });
  }

  private async sent(tx: Tx, id: string): Promise<TransferRow> {
    const row = await this.repository.find(tx, id);
    if (row === null) throw new Error(`transfer ${id} vanished inside its own transaction`);
    return row;
  }
}
