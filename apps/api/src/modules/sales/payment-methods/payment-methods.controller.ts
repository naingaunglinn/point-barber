import { Controller, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import {
  PaymentMethodStatus,
  type PaymentMethodDto,
  type PaymentMethodListQuery,
  type PaymentMethodCreate,
  type PaymentMethodOrder,
  type PaymentMethodUpdate,
  paymentMethodCreateSchema,
  paymentMethodListQuerySchema,
  paymentMethodOrderSchema,
  paymentMethodUpdateSchema,
} from '@point/shared';

import { decide } from '../../../common/access/decide.js';
import { Can, Staff } from '../../../common/access/declarations.js';
import type { GrantSet } from '../../../common/access/grant-set.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { PaymentMethodReads } from './payment-method-reads.js';
import {
  PAYMENT_METHOD_ARCHIVE,
  PAYMENT_METHOD_CREATE,
  PAYMENT_METHOD_REORDER,
  PAYMENT_METHOD_RESTORE,
  PAYMENT_METHOD_UPDATE,
  PaymentMethodWrites,
} from './payment-method-writes.js';

// P4.PMT.01 – 06 (API Part 4 §8 · add-payment-methods-admin design D2): one access declaration each
// (API-PERM-02 · CG-API-02). Order of checks: guard (403) → Zod (400) → business rules.

/** The caller's grants, which the access guard built for this route's declaration (design D2). */
function callerGrants(): GrantSet {
  const grants = RequestContext.current()?.grants;
  if (grants === undefined) throw new Error('payment methods: the access guard built no grant set');
  return grants;
}

@Controller('v1/payment-methods')
export class PaymentMethodsController {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly reads: PaymentMethodReads,
    private readonly writes: PaymentMethodWrites,
  ) {}

  /**
   * P4.PMT.01 — every signed-in staff member reads the ACTIVE, not archived methods (the checkout);
   * `status=0` or `include_archived=true` is a management read: any `payment_method.*` code at any
   * scope (API-PERM-03), checked here with the guard's own decision before anything is read.
   */
  @Get()
  @Staff()
  async list(
    @ZQuery(paymentMethodListQuerySchema) query: PaymentMethodListQuery,
  ): Promise<{ items: PaymentMethodDto[] }> {
    if (query.include_archived || query.status.includes(PaymentMethodStatus.INACTIVE)) {
      const decision = decide(
        { kind: 'canView', module: 'payment_method' },
        callerGrants(),
        { kind: 'none' },
        'GET',
      );
      if (!decision.allow) {
        throw new ProblemException(decision.code, decision.status, {
          ...(decision.required === undefined ? {} : { context: { required: decision.required } }),
        });
      }
    }
    return { items: await this.runner.run((tx) => this.reads.list(tx, query)) };
  }

  /** P4.PMT.02 — company master: `payment_method.create` at company scope; 201. */
  @Post()
  @Can('payment_method.create', { level: 'company' })
  @Audited({ actions: [PAYMENT_METHOD_CREATE] })
  create(@ZBody(paymentMethodCreateSchema) body: PaymentMethodCreate): Promise<PaymentMethodDto> {
    return this.runner.run((tx) => this.writes.create(tx, body));
  }

  /** P4.PMT.06 — `payment_method.update` at company scope; registered before `…/:id` (D2). */
  @Put('order')
  @Can('payment_method.update', { level: 'company' })
  @Audited({ actions: [PAYMENT_METHOD_REORDER] })
  async reorder(
    @ZBody(paymentMethodOrderSchema) body: PaymentMethodOrder,
  ): Promise<{ items: PaymentMethodDto[] }> {
    return { items: await this.runner.run((tx) => this.writes.reorder(tx, body)) };
  }

  /** P4.PMT.03 — company master: `payment_method.update` at company scope (`order` joins before it). */
  @Patch(':id')
  @Can('payment_method.update', { level: 'company' })
  @Audited({ actions: [PAYMENT_METHOD_UPDATE] })
  update(
    @Param('id') id: string,
    @ZBody(paymentMethodUpdateSchema) body: PaymentMethodUpdate,
  ): Promise<PaymentMethodDto> {
    return this.runner.run((tx) => this.writes.update(tx, id, body));
  }

  /** P4.PMT.04 — `payment_method.delete` at company scope; 200, not 201. */
  @Post(':id/archive')
  @HttpCode(200)
  @Can('payment_method.delete', { level: 'company' })
  @Audited({ actions: [PAYMENT_METHOD_ARCHIVE] })
  archive(@Param('id') id: string): Promise<PaymentMethodDto> {
    return this.runner.run((tx) => this.writes.archive(tx, id));
  }

  /** P4.PMT.05 — `payment_method.delete` at company scope; 200. */
  @Post(':id/restore')
  @HttpCode(200)
  @Can('payment_method.delete', { level: 'company' })
  @Audited({ actions: [PAYMENT_METHOD_RESTORE] })
  restore(@Param('id') id: string): Promise<PaymentMethodDto> {
    return this.runner.run((tx) => this.writes.restore(tx, id));
  }
}
