import type { ReportKey } from '@point/shared';

// The query keys of the report screens (add-reports-sales design D14): the catalogue, and one key per report
// and query string — `['report', key, query]` — so a changed filter, range or page is another entry.
export const reportKeys = {
  catalog: ['reports', 'catalog'] as const,
  report: (key: ReportKey, query: string) => ['report', key, query] as const,
  rest: (key: ReportKey, query: string, cursor: string) =>
    ['report', key, query, 'rest', cursor] as const,
  employees: ['reports', 'employees'] as const,
  discountCodes: ['reports', 'discount-codes'] as const,
  paymentMethods: ['reports', 'payment-methods'] as const,
  products: ['reports', 'products'] as const,
  categories: ['reports', 'categories'] as const,
};
