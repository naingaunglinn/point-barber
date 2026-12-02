import { Controller, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import {
  type CountCancel,
  type CountCreate,
  type CountItemAdd,
  type CountItemsUpdate,
  type CountListQuery,
  type CountPost,
  type CountReview,
  type CountReviewQuery,
  type CursorPage,
  type StockCount,
  type StockCountListItem,
  type StockCountWithWarnings,
  countCancelSchema,
  countCreateSchema,
  countItemAddSchema,
  countItemsUpdateSchema,
  countListQuerySchema,
  countPostSchema,
  countReviewQuerySchema,
} from '@point/shared';

import { AccessContext } from '../../../common/access/access-context.js';
import { Can, CanView } from '../../../common/access/declarations.js';
import { toReadScope } from '../../../common/access/read-scope.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { EMPTY_PAGE, outsideScope } from '../stock/empty-page.js';
import { callerActor } from '../stock/stock-reach.js';
import { CountReads } from './count-reads.js';
import { COUNT_START, CountStart } from './count-start.js';

// The eight count routes P6.CNT.01 – 08 (add-stock-counts design D2 · API-PERM-02: one access declaration each).
// The reads and the start are built; the entry, add, review, post and cancel routes are declared with their
// access decorators now, so their reach is tested once (task 2.1), and throw until their part lands.

export const COUNT_UPDATE_ITEMS = 'stock_count.update_items';
export const COUNT_ADD_ITEM = 'stock_count.add_item';
export const COUNT_POST = 'stock_count.post';
export const COUNT_CANCEL = 'stock_count.cancel';

export const notBuilt = (task: string): never => {
  throw new Error(`not built yet: add-stock-counts task ${task}`);
};

@Controller('v1/stock-counts')
export class StockCountsController {
  constructor(
    private readonly reads: CountReads,
    private readonly start: CountStart,
  ) {}

  /** P6.CNT.01 — any `stock.*` code; the counts of the branches in the caller's `stock` scope. */
  @Get()
  @CanView('stock')
  list(
    @ZQuery(countListQuerySchema) query: CountListQuery,
  ): Promise<CursorPage<StockCountListItem>> {
    const scope = toReadScope(AccessContext.scope());
    if (outsideScope(scope, query.branch_id)) return Promise.resolve(EMPTY_PAGE);
    return this.reads.list(query, scope);
  }

  /** P6.CNT.02 — `stock.count` at the branch asked for (a holder of other branches: 403 `forbidden`, CN7). */
  @Post()
  @Can('stock.count', { branch: 'body.branch_id' })
  @Audited({ actions: [COUNT_START] })
  create(@ZBody(countCreateSchema) body: CountCreate): Promise<StockCount> {
    return this.start.start(body, callerActor());
  }

  /** P6.CNT.03 — outside the caller's scope: 404. */
  @Get(':id')
  @CanView('stock', { branch: 'params.id→entity.branch_id' })
  get(@Param('id') id: string): Promise<StockCount> {
    return this.reads.get(id);
  }

  /** P6.CNT.04 — task 3.2. */
  @Patch(':id/items')
  @Can('stock.count', { branch: 'params.id→entity.branch_id' })
  @Audited({ actions: [COUNT_UPDATE_ITEMS] })
  updateItems(
    @Param('id') _id: string,
    @ZBody(countItemsUpdateSchema) _body: CountItemsUpdate,
  ): Promise<StockCount> {
    return notBuilt('3.2');
  }

  /** P6.CNT.05 — task 3.4. */
  @Post(':id/items')
  @HttpCode(200)
  @Can('stock.count', { branch: 'params.id→entity.branch_id' })
  @Audited({ actions: [COUNT_ADD_ITEM] })
  addItem(
    @Param('id') _id: string,
    @ZBody(countItemAddSchema) _body: CountItemAdd,
  ): Promise<StockCount> {
    return notBuilt('3.4');
  }

  /** P6.CNT.06 — a `GET`, so a count outside the scope is 404 — task 3.6. */
  @Get(':id/review')
  @Can('stock.count', { branch: 'params.id→entity.branch_id' })
  review(
    @Param('id') _id: string,
    @ZQuery(countReviewQuerySchema) _query: CountReviewQuery,
  ): Promise<CountReview> {
    return notBuilt('3.6');
  }

  /** P6.CNT.07 — an action: 200 with the count and its warnings — task 4.2. */
  @Post(':id/post')
  @HttpCode(200)
  @Can('stock.count', { branch: 'params.id→entity.branch_id' })
  @Audited({ actions: [COUNT_POST] })
  post(
    @Param('id') _id: string,
    @ZBody(countPostSchema) _body: CountPost,
  ): Promise<StockCountWithWarnings> {
    return notBuilt('4.2');
  }

  /** P6.CNT.08 — task 4.3. */
  @Post(':id/cancel')
  @HttpCode(200)
  @Can('stock.count', { branch: 'params.id→entity.branch_id' })
  @Audited({ actions: [COUNT_CANCEL] })
  cancel(
    @Param('id') _id: string,
    @ZBody(countCancelSchema) _body: CountCancel,
  ): Promise<StockCount> {
    return notBuilt('4.3');
  }
}
