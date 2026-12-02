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

import { AccessContext } from '../../../common/access/access-context.js';
import { Can, CanView } from '../../../common/access/declarations.js';
import { toReadScope } from '../../../common/access/read-scope.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { EMPTY_PAGE, outsideScope } from '../stock/empty-page.js';
import { callerActor, callerGrants } from '../stock/stock-reach.js';
import { PurchaseAccess } from './purchase-access.js';
import { PurchasePost } from './purchase-post.js';
import { PurchaseReads } from './purchase-reads.js';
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
// create) and answer 403 `out_of_scope` for a holder of the code at other branches. The two reads answer what the
// caller's `purchase` scope shows (the partial view — P6-RULE-08).

@Controller('v1/purchases')
export class PurchasesController {
  constructor(
    private readonly writes: PurchaseWrites,
    private readonly posting: PurchasePost,
    private readonly reads: PurchaseReads,
    private readonly access: PurchaseAccess,
  ) {}

  /** P6.PUR.01 — any `purchase.*` code (`purchase.view⁺`), the purchases with a line in the caller's scope. */
  @Get()
  @CanView('purchase')
  list(
    @ZQuery(purchaseListQuerySchema) query: PurchaseListQuery,
  ): Promise<CursorPage<PurchaseListItem>> {
    const scope = toReadScope(AccessContext.requireViewScope('purchase'));
    // A branch outside the caller's scope is an empty page, never an error (API-PERM-03).
    if (outsideScope(scope, query.branch_id)) return Promise.resolve(EMPTY_PAGE);
    return this.reads.list(query, scope);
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
  get(@Param('id') id: string): Promise<Purchase> {
    return this.reads.get(
      id,
      toReadScope(AccessContext.requireViewScope('purchase')),
      callerGrants(),
    );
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
