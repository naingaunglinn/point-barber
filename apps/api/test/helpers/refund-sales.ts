import { randomUUID } from 'node:crypto';

import { DiscountType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import { type BuiltSale, mmt, reportSale } from '../builders/report-scenario.js';

// add-refunds — the fixture sales of the spec (all at B3 on Monday 05/Oct/2026, FINISHED at 10:42 AM unless
// said), written directly with the report builder: SA · SB · SC · SD · SG · SF · SH. Every call builds a new
// sale with the next receipt number, so a test never meets another test's refunds.
const { branches, users } = FIXTURE_IDS;
const DAY = '2026-10-05';
let sequence = 100;

export const nextReceipt = (code = 'B3'): string => {
  sequence += 1;
  return `${code}-2026-OCT-${String(sequence).padStart(5, '0')}`;
};

// A KBZPay payment reference is unique (payments_reference_unique), so each call takes the next one.
let referenceSequence = 9_000_000_000;
export const nextReference = (): string => {
  referenceSequence += 1;
  return `KBZ${referenceSequence}`;
};

type Prisma = PrismaService;
const at = (time: string) => mmt(DAY, time);
const visit = (performer: 'E004' | 'E005') => ({ performer, startedAt: at('10:20') });

/** SA — Ko Aung: Haircut 10,000 + Shave 3,000 + Hair wash 2,000 = 15,000, Cash 15,000; items in that order. */
export const saleA = (prisma: Prisma, finished = at('10:42'), receipt = nextReceipt()) =>
  reportSale(prisma, {
    receipt,
    branch: branches.B3,
    at: finished,
    visit: visit('E004'),
    lines: [
      { service: 'HAIRCUT', name: 'Haircut', price: 10_000, by: 'E004' },
      { service: 'SHAVE', name: 'Shave', price: 3_000, by: 'E004' },
      { service: 'HAIR_WASH', name: 'Hair wash', price: 2_000, by: 'E004' },
    ],
    payments: [{ method: 'CASH', amount: 15_000, by: 'E004' }],
  });

/** SB — Ko Min: Haircut 8,000 + Shave 3,000 = 11,000, Cash 5,000 + KBZPay 6,000 with a unique reference. */
export const saleB = (prisma: Prisma) =>
  reportSale(prisma, {
    receipt: nextReceipt(),
    branch: branches.B3,
    at: at('10:42'),
    visit: visit('E005'),
    lines: [
      { service: 'HAIRCUT', name: 'Haircut', price: 8_000, by: 'E005' },
      { service: 'SHAVE', name: 'Shave', price: 3_000, by: 'E005' },
    ],
    payments: [
      { method: 'CASH', amount: 5_000, by: 'E005' },
      { method: 'KBZPAY', amount: 6_000, by: 'E005', reference: nextReference() },
    ],
  });

/** SC — Ko Min: Haircut 8,000 paid KBZPay 10,000 with a unique reference (the 2,000 change is returned at FINISH). */
export const saleC = (prisma: Prisma) =>
  reportSale(prisma, {
    receipt: nextReceipt(),
    branch: branches.B3,
    at: at('10:42'),
    visit: visit('E005'),
    lines: [{ service: 'HAIRCUT', name: 'Haircut', price: 8_000, by: 'E005' }],
    payments: [{ method: 'KBZPAY', amount: 10_000, by: 'E005', reference: nextReference() }],
  });

/** SD — Ko Min: Haircut 8,000 + Shave 3,000 − discount 1,000 = 10,000 (line nets 7,273 and 2,727), Cash. */
export const saleD = async (prisma: Prisma) => {
  // sales_discount_source_chk: a sale with a discount names its source, here a code of its own.
  const company = await prisma.companies.findFirstOrThrow({ select: { id: true } });
  const discountCodeId = randomUUID();
  await prisma.discount_codes.create({
    data: {
      id: discountCodeId,
      company_id: company.id,
      code: `SD${discountCodeId.slice(0, 8).toUpperCase()}`,
      name_mm: 'SD',
      discount_type: DiscountType.PERCENT,
      discount_percent: 10,
      created_by_user_id: users.E001,
    },
  });
  return reportSale(prisma, {
    discountCodeId,
    receipt: nextReceipt(),
    branch: branches.B3,
    at: at('10:42'),
    visit: visit('E005'),
    lines: [
      { service: 'HAIRCUT', name: 'Haircut', price: 8_000, by: 'E005', discount: 727 },
      { service: 'SHAVE', name: 'Shave', price: 3_000, by: 'E005', discount: 273 },
    ],
    payments: [{ method: 'CASH', amount: 10_000, by: 'E005' }],
  });
};

/** SG — Ko Aung: Haircut 8,000 + transport fee 6,000 = 14,000, Cash (the fee line has no performer). */
export const saleG = (prisma: Prisma) =>
  reportSale(prisma, {
    receipt: nextReceipt(),
    branch: branches.B3,
    at: at('10:42'),
    visit: visit('E004'),
    lines: [
      { service: 'HAIRCUT', name: 'Haircut', price: 8_000, by: 'E004' },
      { transport: true, name: 'Transport fee', price: 6_000 },
    ],
    payments: [{ method: 'CASH', amount: 14_000, by: 'E004' }],
  });

/** SF — a difference sale for Ko Aung's Haircut: one SERVICE line 3,000, Cash. */
export const saleF = (prisma: Prisma) =>
  reportSale(prisma, {
    receipt: nextReceipt(),
    branch: branches.B3,
    at: at('10:42'),
    visit: visit('E004'),
    lines: [{ service: 'HAIRCUT', name: 'Haircut', price: 3_000, by: 'E004' }],
    payments: [{ method: 'CASH', amount: 3_000, by: 'E004' }],
  });

/** SH — a difference sale for the transport fee: one TRANSPORT_FEE line 1,000, Cash. */
export const saleH = (prisma: Prisma) =>
  reportSale(prisma, {
    receipt: nextReceipt(),
    branch: branches.B3,
    at: at('10:42'),
    visit: visit('E004'),
    lines: [{ transport: true, name: 'Transport fee', price: 1_000 }],
    payments: [{ method: 'CASH', amount: 1_000, by: 'E004' }],
  });

export type { BuiltSale };
