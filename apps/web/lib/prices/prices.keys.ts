// The query keys of the price page (CG-UI-07 · add-service-prices design D9): every query and invalidation of
// lib/prices takes its key from here. `service` reaches every grid, history and picker answer of one service.

export const priceKeys = {
  service: (serviceId: string) => ['prices', serviceId] as const,
  detail: (serviceId: string) => ['prices', serviceId, 'service'] as const,
  grid: (serviceId: string, branchId: string, location: string, asOf: string) =>
    ['prices', serviceId, 'grid', branchId, location, asOf] as const,
  history: (
    serviceId: string,
    branchId: string,
    location: string,
    variantId: string | null,
    employeeId: string | null,
  ) => ['prices', serviceId, 'history', branchId, location, variantId, employeeId] as const,
  pickable: (branchId: string, date: string) => ['prices', 'pickable', branchId, date] as const,
};
