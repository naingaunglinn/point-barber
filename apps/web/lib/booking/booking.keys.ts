// The query keys of the staff booking screens (CG-UI-07 · add-staff-booking design D12): every query and
// invalidation of lib/booking takes its key from here. `all` reaches every booking answer.

export const bookingKeys = {
  all: ['booking'] as const,
  /** *My bookings* of P3.BKG.03 — every range (design D12). */
  mine: ['me-bookings'] as const,
  detail: (id: string) => ['booking', 'detail', id] as const,
  lookup: (phone: string) => ['booking', 'lookup', phone] as const,
  barbers: (branchId: string, date: string, serviceIds: readonly string[], home: boolean) =>
    ['booking', 'barbers', branchId, date, serviceIds, home] as const,
  quote: (key: string) => ['booking', 'quote', key] as const,
  services: (branchId: string) => ['booking', 'services', branchId] as const,
  options: (serviceId: string) => ['booking', 'options', serviceId] as const,
  cells: (serviceId: string, branchId: string, home: boolean, date: string) =>
    ['booking', 'cells', serviceId, branchId, home, date] as const,
  dates: (key: string) => ['booking', 'availability', 'dates', key] as const,
  slots: (key: string) => ['booking', 'availability', 'slots', key] as const,
} as const;
