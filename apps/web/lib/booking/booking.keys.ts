// The query keys of the staff booking screens (CG-UI-07 · add-staff-booking design D12): every query and
// invalidation of lib/booking takes its key from here. `all` reaches every booking answer.

export const bookingKeys = {
  all: ['booking'] as const,
  lookup: (phone: string) => ['booking', 'lookup', phone] as const,
  barbers: (branchId: string, date: string, serviceIds: readonly string[], home: boolean) =>
    ['booking', 'barbers', branchId, date, serviceIds, home] as const,
  quote: (key: string) => ['booking', 'quote', key] as const,
} as const;
