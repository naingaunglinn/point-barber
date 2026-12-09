import { LocationType } from '@point/shared';

// The query keys of the walk-in's server state (CG-UI-07 · add-walkin-visit-checkout design D11): every
// query, cache write and invalidation of lib/pos takes its key from here. The open visits sit under
// `['me']`, so the session layer's invalidation of the signed-in user reloads them too.

export const posKeys = {
  openVisits: ['me', 'visits', 'open'] as const,
  sale: (id: string) => ['sale', id] as const,
  visit: (id: string) => ['visit', id] as const,
  collectors: (saleId: string) => ['sale', saleId, 'collectors'] as const,
  services: (branchId: string | undefined) => ['services', branchId, 'simple'] as const,
  /** Every service sold at the branch, option services included (the picker of a sale's lines). */
  offered: (branchId: string | undefined) => ['services', branchId, 'offered'] as const,
  categories: ['service-categories'] as const,
  paymentMethods: ['payment-methods'] as const,
  quote: (
    branchId: string | undefined,
    employeeId: string | undefined,
    date: string | undefined,
    serviceIds: readonly string[] | undefined,
    location: number = LocationType.BRANCH,
  ) => ['quote', branchId, employeeId, date, serviceIds, location] as const,
  receipt: (saleId: string) => ['receipt', saleId] as const,
  receiptPdf: (saleId: string) => ['receipt', saleId, 'pdf'] as const,
};
