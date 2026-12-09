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
  /** The managers' reads (add-attendance-records design D10): "who is in", the records list, one record, the evidence. */
  today: (branchId: string) => ['attendance', 'today', branchId] as const,
  records: ['attendance', 'records'] as const,
  recordsPage: (filters: object) => ['attendance', 'records', filters] as const,
  record: (id: string) => ['attendance', 'record', id] as const,
  evidence: (employeeId: string, date: string) =>
    ['attendance', 'evidence', employeeId, date] as const,
  /** The exceptions board (P5.EXC.01), the month's counts (P5.ATR.08) and the leaves a resolve may link (P2.LV.01). */
  exceptions: ['attendance', 'exceptions'] as const,
  exceptionsPage: (filters: object) => ['attendance', 'exceptions', filters] as const,
  summary: (branchId: string, month: string) => ['attendance', 'summary', branchId, month] as const,
  coveringLeaves: (employeeId: string, date: string) =>
    ['attendance-form', 'leaves', employeeId, date] as const,
  /** The form's employee pick list: no attendance read ever depends on it. */
  employees: (branchId: string, date: string) =>
    ['attendance-form', 'employees', branchId, date] as const,
};

/** What a record write invalidates: the lists, the drawer's record and the board (every `['attendance', …]` read of the managers). */
export const RECORD_INVALIDATIONS = [
  ['attendance', 'today'],
  ['attendance', 'records'],
  ['attendance', 'record'],
  ['attendance', 'evidence'],
] as const;

/** What an exception resolution invalidates: the board and its counts, "who is in" and the records, and the leave lists. */
export const RESOLVE_INVALIDATIONS = [
  ['attendance', 'exceptions'],
  ['attendance', 'summary'],
  ['attendance', 'today'],
  ['attendance', 'records'],
  ['attendance', 'record'],
  ['leaves'],
  ['me', 'leaves'],
] as const;
