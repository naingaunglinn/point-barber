'use client';

import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';

import { EmployeeStatus } from '@point/shared';

import { api } from '../api/client';
import { reportKeys } from './reports.keys';

// The choices of the report filters (add-reports-sales design D14 · AD-RPT-01): the employees of ② and ④ and
// the discount codes of ④, read from the lists a Manager already holds (`employee.view`, `discount.view`).
// Only the members the filter shows are parsed.

export interface FilterOption {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
}

const named = z.object({ id: z.uuid(), name_mm: z.string(), name_en: z.string().nullable() });
const employeePage = z.object({ items: z.array(named) });
const codePage = z.object({
  items: z.array(
    z.object({
      id: z.uuid(),
      code: z.string(),
      name_mm: z.string(),
      name_en: z.string().nullable(),
    }),
  ),
});

/** P1.EMP.01 — the active employees, at most 100. */
export function useEmployeeOptions(enabled: boolean) {
  return useQuery({
    queryKey: reportKeys.employees,
    queryFn: async (): Promise<readonly FilterOption[]> =>
      employeePage.parse(await api<unknown>(`/employees?status=${EmployeeStatus.ACTIVE}&limit=100`))
        .items,
    enabled,
    staleTime: 60_000,
  });
}

/** P4.DSC.01 — the company's discount codes, at most 100; the code is the name the filter shows. */
export function useDiscountCodeOptions(enabled: boolean) {
  return useQuery({
    queryKey: reportKeys.discountCodes,
    queryFn: async (): Promise<readonly FilterOption[]> =>
      codePage
        .parse(await api<unknown>('/discount-codes?limit=100'))
        .items.map((item) => ({ id: item.id, name_mm: item.code, name_en: item.code })),
    enabled,
    staleTime: 60_000,
  });
}
