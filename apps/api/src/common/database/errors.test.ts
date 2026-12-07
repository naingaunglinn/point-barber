import { describe, expect, it } from 'vitest';

import {
  isDiscountCodeTaken,
  isDiscountRequestPending,
  isLeaveTypeNameTaken,
  isPayrollRunOverlap,
} from './errors.js';

// add-leave-types design D5 — the matcher behind 409 already_exists on a leave type's name.
const violation = (index: string, code = 'P2002') => ({
  code,
  meta: { driverAdapterError: { cause: { originalCode: '23505', constraint: { index } } } },
});

describe('isLeaveTypeNameTaken', () => {
  it('matches a unique violation of leave_types_name_active, from a model call or a raw query', () => {
    expect(isLeaveTypeNameTaken(violation('leave_types_name_active'))).toBe(true);
    expect(isLeaveTypeNameTaken(violation('leave_types_name_active', 'P2010'))).toBe(true);
  });

  it('does not match another index or a value that is not an error', () => {
    expect(isLeaveTypeNameTaken(violation('branches_company_id_code_idx'))).toBe(false);
    expect(isLeaveTypeNameTaken(new Error('boom'))).toBe(false);
    expect(isLeaveTypeNameTaken(null)).toBe(false);
  });
});

describe('isDiscountCodeTaken', () => {
  it('matches a unique violation of discount_codes_company_id_code_idx only', () => {
    expect(isDiscountCodeTaken(violation('discount_codes_company_id_code_idx'))).toBe(true);
    expect(isDiscountCodeTaken(violation('discount_codes_company_id_code_idx', 'P2010'))).toBe(
      true,
    );
    expect(isDiscountCodeTaken(violation('leave_types_name_active'))).toBe(false);
    expect(isDiscountCodeTaken(null)).toBe(false);
  });
});

describe('isDiscountRequestPending', () => {
  it('matches a unique violation of discount_requests_one_pending, from a model call or a raw query', () => {
    expect(isDiscountRequestPending(violation('discount_requests_one_pending'))).toBe(true);
    expect(isDiscountRequestPending(violation('discount_requests_one_pending', 'P2010'))).toBe(
      true,
    );
    expect(isDiscountRequestPending(violation('payments_reference_unique'))).toBe(false);
    expect(isDiscountRequestPending(new Error('boom'))).toBe(false);
  });
});

// add-payroll-runs task 2.3 — the matcher behind 409 `period_overlap` (P5-RULE-05 · API-IDEM-05).
describe('isPayrollRunOverlap', () => {
  const exclusion = (originalCode: string, constraint: string) => ({
    code: 'P2010',
    meta: {
      driverAdapterError: {
        cause: {
          originalCode,
          originalMessage: `conflicting key value violates exclusion constraint "${constraint}"`,
        },
      },
    },
  });

  it('matches the 23P01 of payroll_runs_no_overlap only', () => {
    expect(isPayrollRunOverlap(exclusion('23P01', 'payroll_runs_no_overlap'))).toBe(true);
    expect(isPayrollRunOverlap(exclusion('23P01', 'leaves_no_overlap'))).toBe(false);
    expect(isPayrollRunOverlap(exclusion('23505', 'payroll_runs_no_overlap'))).toBe(false);
    expect(isPayrollRunOverlap(new Error('boom'))).toBe(false);
  });
});
