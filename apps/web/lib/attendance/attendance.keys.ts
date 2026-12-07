// The query keys of the attendance screens (CG-UI-07 · add-attendance-clock design D10): every query and
// invalidation of lib/attendance takes its key from here; part A6 adds the `attendance.clocked`
// invalidation of the first two is in `attendance-map.ts` (part A6).

export const attendanceKeys = {
  all: ['attendance'] as const,
  status: ['attendance', 'status'] as const,
  /** Every own-attendance list, whatever its dates (the prefix of `me(from, to)`). */
  meAll: ['attendance', 'me'] as const,
  me: (from: string, to: string) => ['attendance', 'me', from, to] as const,
  qr: (branchId: string) => ['attendance', 'qr', branchId] as const,
};
