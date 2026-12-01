import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type FieldError,
  type PaymentMethodCreate,
  type PaymentMethodDto,
  PaymentMethodKind,
  PaymentMethodStatus,
  type PaymentMethodUpdate,
  isZawgyi,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid, uuidV7 } from '../../../common/http/uuid-v7.js';
import { CurrentCompany } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import { toPaymentMethodDto } from '../payments/payments.js';
import {
  type PaymentMethodListRow,
  PaymentMethodsRepository,
} from '../repositories/payment-methods.repository.js';
import { ReferenceFormat } from './reference-format.js';

// P4.PMT.02 / 03 — the company-master writes of the payment methods (add-payment-methods-admin design
// D1 · D4 · D5 · D6 · D8). Each runs inside the caller's TransactionRunner.run; the audit rows carry no
// branch (P4-RULE-21 · API-AUD-01). Order of checks (D2): Zod (the pipe) → Zawgyi → the pattern → the
// row under its lock → `expected_updated_at` → system rows → names → diff.

export const PAYMENT_METHOD_CREATE = 'payment_method.create';
export const PAYMENT_METHOD_UPDATE = 'payment_method.update';
const ENTITY = 'payment_methods';

const EDITABLE = [
  'name_mm',
  'name_en',
  'requires_reference',
  'requires_verification',
  'reference_regex',
  'status',
] as const;
type Editable = (typeof EDITABLE)[number];

/** The members sent with a value other than the stored one, in EDITABLE order. */
function changedMembers(stored: PaymentMethodListRow, sent: PaymentMethodUpdate): Editable[] {
  return EDITABLE.filter((member) => sent[member] !== undefined && sent[member] !== stored[member]);
}

/**
 * The refusals of the two system rows (design D6 · recorded reading 18): CASH off or asking for a
 * reference, KBZPAY without its reference rule or its verification. Only a changed member counts.
 */
function breaksSystemRow(code: string, sent: PaymentMethodUpdate, changes: Editable[]): boolean {
  const changed = (member: Editable) => changes.includes(member);
  if (code === 'CASH')
    return (
      (changed('status') && sent.status === PaymentMethodStatus.INACTIVE) ||
      (changed('requires_reference') && sent.requires_reference === true)
    );
  if (code === 'KBZPAY')
    return (
      (changed('requires_reference') && sent.requires_reference === false) ||
      (changed('requires_verification') && sent.requires_verification === false)
    );
  return false;
}

/** Zawgyi text in a name is refused, one `errors[]` item per member (API-SHAPE-05 · AD-FORM-13). */
function assertNoZawgyi(names: {
  readonly name_mm?: string;
  readonly name_en?: string | null;
}): void {
  const errors: FieldError[] = (['name_mm', 'name_en'] as const)
    .filter((member) => {
      const text = names[member];
      return typeof text === 'string' && isZawgyi(text);
    })
    .map((field) => ({ field, code: ErrorCode.ZAWGYI_TEXT }));
  if (errors.length > 0) throw new ProblemException(ErrorCode.ZAWGYI_TEXT, 400, { errors });
}

@Injectable()
export class PaymentMethodWrites {
  constructor(
    private readonly repository: PaymentMethodsRepository,
    private readonly company: CurrentCompany,
    private readonly audit: Audit,
    private readonly clock: Clock,
  ) {}

  /**
   * P4.PMT.02 — an ACTIVE, not archived row; `is_cash` = (`kind` = 1); a blank pattern is no pattern. The
   * code (archived rows included) and the name are checked first (409 `already_exists`; the unique
   * indexes decide a race — D3); placed last unless a `sort_order` is sent (PM7).
   */
  async create(tx: Tx, body: PaymentMethodCreate): Promise<PaymentMethodDto> {
    assertNoZawgyi(body);
    ReferenceFormat.check(body.reference_regex);
    const companyId = await this.company.id(tx);
    if (
      (await this.repository.codes(tx, companyId)).has(body.code) ||
      (await this.repository.nameTaken(tx, body.name_mm))
    )
      throw new ProblemException(ErrorCode.ALREADY_EXISTS, 409);
    const now = this.clock.now();
    const members = {
      code: body.code,
      name_mm: body.name_mm,
      name_en: body.name_en ?? null,
      kind: body.kind,
      is_cash: body.kind === PaymentMethodKind.CASH,
      requires_reference: body.requires_reference,
      requires_verification: body.requires_verification,
      reference_regex: body.reference_regex ?? null,
      sort_order: body.sort_order ?? (await this.repository.maxSortOrder(tx)) + 1,
    };
    const id = uuidV7(now.getTime());
    await this.repository.insert(tx, { id, company_id: companyId, ...members }, now);
    await this.audit.emit({
      action: PAYMENT_METHOD_CREATE,
      entity_type: ENTITY,
      entity_id: id,
      branch_id: null,
      before: null,
      after: members,
    });
    return toPaymentMethodDto(await this.stored(tx, id));
  }

  /**
   * P4.PMT.03 — the row under its lock: unknown or archived → 404, a stale `expected_updated_at` → 409
   * `conflict` (to the millisecond — API-IDEM-04), a system-row rule → 409 `system_row`, a name taken →
   * 409 `already_exists`, then only the changed members, or nothing and no audit row (D4 · D6 · D8).
   * The verification flag is an ordinary member (PM5 = A): no payment row is read.
   */
  async update(tx: Tx, id: string, body: PaymentMethodUpdate): Promise<PaymentMethodDto> {
    assertNoZawgyi(body);
    ReferenceFormat.check(body.reference_regex);
    const stored = isUuid(id) ? await this.repository.lockById(tx, id) : null;
    if (stored === null || stored.archived_at !== null)
      throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    if (stored.updated_at.getTime() !== new Date(body.expected_updated_at).getTime())
      throw new ProblemException(ErrorCode.CONFLICT, 409);
    const changes = changedMembers(stored, body);
    if (breaksSystemRow(stored.code, body, changes))
      throw new ProblemException(ErrorCode.SYSTEM_ROW, 409);
    if (
      body.name_mm !== undefined &&
      changes.includes('name_mm') &&
      (await this.repository.nameTaken(tx, body.name_mm, id))
    )
      throw new ProblemException(ErrorCode.ALREADY_EXISTS, 409);
    if (changes.length === 0) {
      this.audit.skip();
      return toPaymentMethodDto(stored);
    }
    const after = Object.fromEntries(changes.map((member) => [member, body[member]]));
    const row = await this.repository.update(tx, id, after, this.clock.now());
    await this.audit.emit({
      action: PAYMENT_METHOD_UPDATE,
      entity_type: ENTITY,
      entity_id: id,
      branch_id: null,
      before: Object.fromEntries(changes.map((member) => [member, stored[member]])),
      after,
    });
    return toPaymentMethodDto(row);
  }

  private async stored(tx: Tx, id: string): Promise<PaymentMethodListRow> {
    const row = await this.repository.find(tx, id);
    if (row === null) throw new Error(`payment method ${id} vanished inside its own transaction`);
    return row;
  }
}
