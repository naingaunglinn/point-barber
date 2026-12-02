import { Controller, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import {
  type CursorPage,
  type Purchase,
  type PurchaseCancel,
  type PurchaseCreate,
  type PurchaseItemsReplace,
  type PurchaseListItem,
  type PurchaseListQuery,
  type PurchasePost as PurchasePostBody,
  type PurchaseUpdate,
  purchaseCancelSchema,
  purchaseCreateSchema,
  purchaseItemsReplaceSchema,
  purchaseListQuerySchema,
  purchasePostSchema,
  purchaseUpdateSchema,
} from '@point/shared';

import { Can, CanView } from '../../../common/access/declarations.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { callerActor, callerGrants } from '../stock/stock-reach.js';
import { PurchaseAccess } from './purchase-access.js';
import { PurchasePost } from './purchase-post.js';
import {
  PURCHASE_CANCEL,
  PURCHASE_CREATE,
  PURCHASE_POST,
  PURCHASE_REQUEST_POST,
  PURCHASE_UPDATE,
  PURCHASE_UPDATE_ITEMS,
  PurchaseWrites,
} from './purchase-writes.js';

// The eight purchase routes P6.PUR.01 – 08 (add-purchases design D2 · API-PERM-02: one access declaration each).
// The writes name every line's branch (the stored lines through the loaders of `PurchaseAccess`, the body's for
// create) and answer 403 `out_of_scope` for a holder of the code at other branches. The two reads are built by
// part B (tasks 4.2 / 4.4): the guard is in place and tested now, the handlers throw until then.

@Controller('v1/purchases')
export class PurchasesController {
  constructor(
    private readonly writes: PurchaseWrites,
    private readonly posting: PurchasePost,
    private readonly access: PurchaseAccess,
  ) {}

  /** P6.PUR.01 — any `purchase.*` code (`purchase.view⁺`), the purchases with a line in the caller's scope. */
  @Get()
  @CanView('purchase')
  list(
    @ZQuery(purchaseListQuerySchema) _query: PurchaseListQuery,
  ): Promise<CursorPage<PurchaseListItem>> {
    return Promise.reject(notBuilt('4.2'));
  }

  /** P6.PUR.02 — `purchase.create` at every line's branch. */
  @Post()
  @Can('purchase.create', { branch: 'body.items[].branch_id', scopeError: 'out_of_scope' })
  @Audited({ actions: [PURCHASE_CREATE] })
  create(@ZBody(purchaseCreateSchema) body: PurchaseCreate): Promise<Purchase> {
    return this.writes.create(body, callerActor(), callerGrants());
  }

  /** P6.PUR.03 — a read when any line's branch is in scope (404 when none is). */
  @Get(':id')
  @CanView('purchase', { branch: 'params.id→entity.branch_ids' })
  get(@Param('id') _id: string): Promise<Purchase> {
    return Promise.reject(notBuilt('4.4'));
  }

  /** P6.PUR.04 */
  @Patch(':id')
  @Can('purchase.update', { branch: 'params.id→entity.branch_ids', scopeError: 'out_of_scope' })
  @Audited({ actions: [PURCHASE_UPDATE] })
  update(
    @Param('id') id: string,
    @ZBody(purchaseUpdateSchema) body: PurchaseUpdate,
  ): Promise<Purchase> {
    return this.writes.updateHeader(id, body, callerGrants());
  }

  /** P6.PUR.05 — the stored lines through the guard, the new lines' branches here, before the lock. */
  @Put(':id/items')
  @Can('purchase.update', { branch: 'params.id→entity.branch_ids', scopeError: 'out_of_scope' })
  @Audited({ actions: [PURCHASE_UPDATE_ITEMS] })
  replaceItems(
    @Param('id') id: string,
    @ZBody(purchaseItemsReplaceSchema) body: PurchaseItemsReplace,
  ): Promise<Purchase> {
    const grants = callerGrants();
    this.access.assertCovers(
      grants,
      'purchase.update',
      body.items.map((item) => item.branch_id),
    );
    return this.writes.replaceItems(id, body, grants);
  }

  /** P6.PUR.06 — an action: 200 with the purchase; the audit row is the write. */
  @Post(':id/request-post')
  @HttpCode(200)
  @Can('purchase.update', { branch: 'params.id→entity.branch_ids', scopeError: 'out_of_scope' })
  @Audited({ actions: [PURCHASE_REQUEST_POST] })
  requestPost(@Param('id') id: string): Promise<Purchase> {
    return this.writes.requestPost(id, callerActor(), callerGrants());
  }

  /** P6.PUR.07 — `purchase.post` at every line's branch; 200 with the purchase and its warnings. */
  @Post(':id/post')
  @HttpCode(200)
  @Can('purchase.post', { branch: 'params.id→entity.branch_ids', scopeError: 'out_of_scope' })
  @Audited({ actions: [PURCHASE_POST] })
  post(
    @Param('id') id: string,
    @ZBody(purchasePostSchema) body: PurchasePostBody,
  ): Promise<Purchase> {
    return this.posting.post(id, body, callerActor(), callerGrants());
    @Param('id') _id: string,
    @ZBody(purchasePostSchema) _body: PurchasePostBody,
  ): Promise<Purchase> {
    return Promise.reject(notBuilt('3.2'));
  }

  /** P6.PUR.08 — `purchase.delete` at every line's branch. */
  @Post(':id/cancel')
  @HttpCode(200)
  @Can('purchase.delete', { branch: 'params.id→entity.branch_ids', scopeError: 'out_of_scope' })
  @Audited({ actions: [PURCHASE_CANCEL] })
  cancel(
    @Param('id') id: string,
    @ZBody(purchaseCancelSchema) body: PurchaseCancel,
  ): Promise<Purchase> {
    return this.writes.cancel(id, body, callerGrants());
  }
}

/** The body of a declared route whose part has not landed (the stock routes do the same — `stock/not-built.ts`). */
function notBuilt(task: string): Error {
  return new Error(`not built yet: add-purchases task ${task}`);
}
