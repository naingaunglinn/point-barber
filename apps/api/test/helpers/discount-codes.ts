import { randomUUID } from 'node:crypto';

import { DiscountCodeStatus, DiscountScope, DiscountType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';

// add-discount-codes — the test builder of design D11: a code written directly (the endpoints under test
// make their own). Names are the fixture pair of spec-fixtures; U Kyaw Zin is the creator.

export interface CodeSpec {
  readonly code: string;
  readonly name_en?: string;
  readonly percent?: number;
  readonly amount?: number;
  readonly isPublic?: boolean;
  readonly oncePerCustomer?: boolean;
  readonly maxUses?: number;
  readonly branches?: readonly string[];
  readonly validFrom?: string;
  readonly validTo?: string;
  readonly inactive?: boolean;
  readonly archivedAt?: Date;
  readonly updatedAt?: Date;
}

const day = (value: string | undefined) =>
  value === undefined ? null : new Date(`${value}T00:00:00Z`);

/** Writes the code (PERCENT 10 unless an amount is given) and its branch rows; returns its id. */
export async function codeRow(prisma: PrismaService, spec: CodeSpec): Promise<string> {
  const id = randomUUID();
  const company = await prisma.companies.findFirstOrThrow({ select: { id: true } });
  const branches = spec.branches ?? [];
  await prisma.discount_codes.create({
    data: {
      id,
      company_id: company.id,
      code: spec.code,
      name_mm: `${spec.code} မြန်မာ`,
      name_en: spec.name_en ?? null,
      discount_type: spec.amount === undefined ? DiscountType.PERCENT : DiscountType.AMOUNT,
      discount_percent: spec.amount === undefined ? (spec.percent ?? 10) : null,
      discount_amount: spec.amount === undefined ? null : BigInt(spec.amount),
      is_public: spec.isPublic ?? false,
      once_per_customer: spec.oncePerCustomer ?? false,
      max_uses: spec.maxUses ?? null,
      scope_type: branches.length > 0 ? DiscountScope.BRANCHES : DiscountScope.ALL_BRANCHES,
      valid_from: day(spec.validFrom),
      valid_to: day(spec.validTo),
      status: spec.inactive === true ? DiscountCodeStatus.INACTIVE : DiscountCodeStatus.ACTIVE,
      created_by_user_id: FIXTURE_IDS.users.E001,
      archived_at: spec.archivedAt ?? null,
      ...(spec.updatedAt === undefined ? {} : { updated_at: spec.updatedAt }),
    },
  });
  await prisma.discount_code_branches.createMany({
    data: branches.map((branchId) => ({
      id: randomUUID(),
      discount_code_id: id,
      branch_id: branchId,
    })),
  });
  return id;
}

/** A valid create body; members of `extra` replace the defaults. */
export const createBody = (extra: Record<string, unknown> = {}) => ({
  code: 'REGULAR10',
  name_mm: 'ဖောက်သည်',
  discount_type: DiscountType.PERCENT,
  discount_percent: 10,
  scope_type: DiscountScope.ALL_BRANCHES,
  ...extra,
});
