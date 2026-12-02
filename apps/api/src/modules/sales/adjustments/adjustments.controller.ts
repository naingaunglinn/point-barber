import { Controller, HttpCode, Param, Post } from '@nestjs/common';
import { type SaleAdjustmentCreate, type SaleDto, saleAdjustmentCreateSchema } from '@point/shared';

import { Can } from '../../../common/access/declarations.js';
import { ZBody } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { SaleViewers } from '../view/sale-viewers.js';
import { ADJUSTMENT_CREATE } from './adjustment-actions.js';
import { Adjustments } from './adjustments.js';

// P4.ADJ.01 - the Admin correction of a FINISHED sale (design D2 · API-PERM-02 · API-PERM-03): the code
// `sale.adjust` covering the branch of the sale decides here, and nobody gets it through `orSelf` - the
// own work of a performer is not covered (P4-RULE-03). The controller only passes the request on.
@Controller('v1')
export class AdjustmentsController {
  constructor(
    private readonly viewers: SaleViewers,
    private readonly adjustments: Adjustments,
  ) {}

  /** 200 `Sale`; a repeat of the same effective value answers 200 too and writes nothing. */
  @Post('sales/:id/adjustments')
  @HttpCode(200)
  @Can('sale.adjust', { branch: 'params.id→entity.branch_id' })
  @Audited({ actions: [ADJUSTMENT_CREATE] })
  async create(
    @Param('id') id: string,
    @ZBody(saleAdjustmentCreateSchema) body: SaleAdjustmentCreate,
  ): Promise<SaleDto> {
    return this.adjustments.apply(await this.viewers.current(), id, body);
  }
}
