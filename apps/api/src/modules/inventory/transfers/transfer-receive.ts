import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  MovementType,
  StockTransferStatus,
  type StockTransferWithWarnings,
  type TransferReceive as TransferReceiveBody,
  type WarningDto,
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
import { assertNoZawgyi, invalidTransition } from './transfer-checks.js';
import { TransferDtos } from './transfer-dtos.js';
import { TransferEvents } from './transfer-notifier.js';
import { assertEveryLineOnce, assertReasons, lineDifference } from './transfer-rules.js';
import { TRANSFER_ENTITY } from './transfer-writes.js';

// P6.TRF.08 — Receive (add-stock-transfers design D3 · D7 · P6-RULE-02 / 09 / 12 · F-P6-06 · research E7 · owner D4 ·
// TR6 ★): the transfer row `FOR UPDATE` first, every line once with its arrived quantity, a reason for every
// difference, one TRANSFER_IN per line above 0 at the receiving branch. A shortfall writes no movement: the
// TRANSFER_OUT already took the full quantity from the sender. A repeat with the same quantities answers 200.

export const TRANSFER_RECEIVE = 'transfer.receive';

@Injectable()
export class TransferReceive {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly repository: TransfersRepository,
    private readonly ledger: StockLedger,
    private readonly dtos: TransferDtos,
    private readonly audit: Audit,
    private readonly clock: Clock,
    private readonly events: TransferEvents,
  ) {}

  receive(
    id: string,
    body: TransferReceiveBody,
    actor: Actor,
    grants: GrantSet,
  ): Promise<StockTransferWithWarnings> {
    return this.runner.run(async (tx) => {
      const stored = isUuid(id) ? await this.repository.lock(tx, id) : null;
      if (stored === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      const lines = await this.repository.items(tx, id);
      if (stored.status === StockTransferStatus.RECEIVED) {
        // Same quantities → the current state; any other count → 409 (reasons are not compared — TR6 ★).
        const same =
          body.items.length === lines.length &&
          lines.every(
            (line) =>
              body.items.find((item) => item.item_id === line.id)?.quantity_received ===
              line.quantity_received,
          );
        if (!same) throw invalidTransition(stored);
        this.audit.skip();
        return { ...(await this.dtos.detail(tx, stored, actor, grants)), warnings: [] };
      }
      if (stored.status !== StockTransferStatus.SENT) throw invalidTransition(stored);

      assertEveryLineOnce(
        lines.map((line) => line.id),
        body,
      );
      assertNoZawgyi(
        Object.fromEntries(
          body.items.map((item, index) => [
            `items[${index}].difference_reason`,
            item.difference_reason,
          ]),
        ),
      );
      assertReasons(lines, body);

      const at = this.clock.now();
      const byId = new Map(body.items.map((item) => [item.item_id, item]));
      const posted = await this.ledger.post(
        tx,
        actor.user_id,
        lines.flatMap((line) => {
          const received = byId.get(line.id)?.quantity_received ?? 0;
          return received > 0
            ? [
                {
                  branch_id: stored.to_branch_id,
                  product_id: line.product_id,
                  movement_type: MovementType.TRANSFER_IN,
                  quantity_delta: received,
                  ref: { stock_transfer_item_id: line.id },
                  occurred_at: at,
                },
              ]
            : [];
        }),
      );
      const warnings: WarningDto[] = [];
      for (const line of lines) {
        const received = byId.get(line.id)?.quantity_received ?? 0;
        const reason =
          received === line.quantity_sent ? null : (byId.get(line.id)?.difference_reason ?? null);
        await this.repository.updateItem(
          tx,
          line.id,
          { quantity_received: received, difference_reason: reason },
          at,
        );
        const difference = lineDifference({
          quantity_sent: line.quantity_sent,
          quantity_received: received,
        });
        if (difference !== null && difference < 0) {
          warnings.push({
            code: 'short_received',
            params: { item_id: line.id, short: -difference },
          });
        } else if (difference !== null && difference > 0) {
          warnings.push({ code: 'over_received', params: { item_id: line.id, over: difference } });
        }
      }
      await this.repository.update(tx, id, {
        status: StockTransferStatus.RECEIVED,
        received_at: at,
        received_by_user_id: actor.user_id,
        updated_at: at,
      });
      const row = await this.stored(tx, id);
      const received = await this.repository.items(tx, id);
      this.events.received(row, received, actor.user_id);
      await this.audit.emit({
        action: TRANSFER_RECEIVE,
        entity_type: TRANSFER_ENTITY,
        entity_id: id,
        branch_id: row.to_branch_id,
        before: { status: stored.status },
        after: {
          status: row.status,
          items: received.map((line) => ({
            id: line.id,
            quantity_received: line.quantity_received,
            difference_reason: line.difference_reason,
          })),
        },
      });
      return {
        ...(await this.dtos.detail(tx, row, actor, grants)),
        warnings: [...warnings, ...posted.warnings],
      };
    });
  }

  private async stored(tx: Tx, id: string): Promise<TransferRow> {
    const row = await this.repository.find(tx, id);
    if (row === null) throw new Error(`transfer ${id} vanished inside its own transaction`);
    return row;
  }
}
