import { Controller, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import {
  type CursorPage,
  type StockTransfer,
  type StockTransferWithWarnings,
  type TransferCancel,
  type TransferCreate,
  type TransferItemsReplace,
  type TransferListItem,
  type TransferListQuery,
  type TransferReceive as TransferReceiveBody,
  type TransferSend as TransferSendBody,
  type TransferUpdate,
  type MyTransfersQuery,
  myTransfersQuerySchema,
  transferCancelSchema,
  transferCreateSchema,
  transferItemsReplaceSchema,
  transferListQuerySchema,
  transferReceiveSchema,
  transferSendSchema,
  transferUpdateSchema,
} from '@point/shared';

import { AccessContext } from '../../../common/access/access-context.js';
import { Can, CanView, Self } from '../../../common/access/declarations.js';
import { toReadScope } from '../../../common/access/read-scope.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { EMPTY_PAGE, outsideScope } from '../stock/empty-page.js';
import { callerActor, callerGrants } from '../stock/stock-reach.js';
import { TransferReads } from './transfer-reads.js';
import { TRANSFER_RECEIVE, TransferReceive } from './transfer-receive.js';
import { TRANSFER_SEND, TransferSend } from './transfer-send.js';
import {
  TRANSFER_CANCEL,
  TRANSFER_CREATE,
  TRANSFER_UPDATE,
  TRANSFER_UPDATE_ITEMS,
  TransferWrites,
} from './transfer-writes.js';

// The nine transfer routes P6.TRF.01 – 09 (add-stock-transfers design D2 · API-PERM-02: one access declaration each).
// The read guard is the any-of loader of `TransferAccess`; every write names the branch it acts on (the sending branch,
// the receiving branch for receive) and answers 403 `out_of_scope` for a holder of the code at other branches.

@Controller('v1/stock-transfers')
export class TransfersController {
  constructor(
    private readonly reads: TransferReads,
    private readonly writes: TransferWrites,
    private readonly sending: TransferSend,
    private readonly receiving: TransferReceive,
  ) {}

  /** P6.TRF.01 — any `transfer.*` code (`transfer.view⁺`), the transfers with a branch in the caller's scope. */
  @Get()
  @CanView('transfer')
  list(
    @ZQuery(transferListQuerySchema) query: TransferListQuery,
  ): Promise<CursorPage<TransferListItem>> {
    const scope = toReadScope(AccessContext.scope());
    if (outsideScope(scope, query.branch_id)) return Promise.resolve(EMPTY_PAGE);
    return this.reads.list(query, scope);
  }

  /** P6.TRF.03 — `transfer.create` at the sending branch. */
  @Post()
  @Can('transfer.create', { branch: 'body.from_branch_id', scopeError: 'out_of_scope' })
  @Audited({ actions: [TRANSFER_CREATE] })
  create(@ZBody(transferCreateSchema) body: TransferCreate): Promise<StockTransfer> {
    return this.writes.create(body, callerActor(), callerGrants());
  }

  /** P6.TRF.04 — either branch, or the named receiver without a code (owner D4). */
  @Get(':id')
  @CanView('transfer', { branch: 'params.id→entity.branch_ids', orSelf: 'transfer.receiver' })
  get(@Param('id') id: string): Promise<StockTransfer> {
    return this.reads.get(id, callerActor(), callerGrants());
  }

  /** P6.TRF.05 */
  @Patch(':id')
  @Can('transfer.update', { branch: 'params.id→entity.from_branch_id', scopeError: 'out_of_scope' })
  @Audited({ actions: [TRANSFER_UPDATE] })
  update(
    @Param('id') id: string,
    @ZBody(transferUpdateSchema) body: TransferUpdate,
  ): Promise<StockTransfer> {
    return this.writes.updateHeader(id, body, callerActor(), callerGrants());
  }

  /** P6.TRF.06 */
  @Put(':id/items')
  @Can('transfer.update', { branch: 'params.id→entity.from_branch_id', scopeError: 'out_of_scope' })
  @Audited({ actions: [TRANSFER_UPDATE_ITEMS] })
  replaceItems(
    @Param('id') id: string,
    @ZBody(transferItemsReplaceSchema) body: TransferItemsReplace,
  ): Promise<StockTransfer> {
    return this.writes.replaceItems(id, body, callerActor(), callerGrants());
  }

  /** P6.TRF.07 — an action: 200 with the transfer and its warnings. */
  @Post(':id/send')
  @HttpCode(200)
  @Can('transfer.send', { branch: 'params.id→entity.from_branch_id', scopeError: 'out_of_scope' })
  @Audited({ actions: [TRANSFER_SEND] })
  send(
    @Param('id') id: string,
    @ZBody(transferSendSchema) body: TransferSendBody,
  ): Promise<StockTransferWithWarnings> {
    return this.sending.send(id, body, callerActor(), callerGrants());
  }

  /** P6.TRF.08 — `transfer.receive` at the receiving branch, or the named receiver / the branch's staff without a code. */
  @Post(':id/receive')
  @HttpCode(200)
  @Can('transfer.receive', {
    branch: 'params.id→entity.to_branch_id',
    orSelf: 'transfer.receiver',
    scopeError: 'out_of_scope',
  })
  @Audited({ actions: [TRANSFER_RECEIVE] })
  receive(
    @Param('id') id: string,
    @ZBody(transferReceiveSchema) body: TransferReceiveBody,
  ): Promise<StockTransferWithWarnings> {
    return this.receiving.receive(id, body, callerActor(), callerGrants());
  }

  /** P6.TRF.09 — `transfer.delete` at the sending branch. */
  @Post(':id/cancel')
  @HttpCode(200)
  @Can('transfer.delete', { branch: 'params.id→entity.from_branch_id', scopeError: 'out_of_scope' })
  @Audited({ actions: [TRANSFER_CANCEL] })
  cancel(
    @Param('id') id: string,
    @ZBody(transferCancelSchema) body: TransferCancel,
  ): Promise<StockTransfer> {
    return this.writes.cancel(id, body, callerActor(), callerGrants());
  }
}

// P6.TRF.02 — the transfers the caller may receive, without a code (owner D4 · TR3 ★).
@Controller('v1/me/stock-transfers')
export class MyTransfersController {
  constructor(private readonly reads: TransferReads) {}

  @Get()
  @Self()
  list(
    @ZQuery(myTransfersQuerySchema) query: MyTransfersQuery,
  ): Promise<{ items: TransferListItem[] }> {
    return this.reads.listOwn(callerActor(), query);
  }
}
