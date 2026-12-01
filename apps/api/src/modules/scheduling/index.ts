// Public surface of the `scheduling` module (CG-ARCH-01 · ADR-001 rule 1).
export { SchedulingModule } from './scheduling.module.js';
// add-leave-types (design D1): the leave-type service — `lockActive(tx, id)` is the type lock of
// add-leave-requests (#32) — and the row it answers.
export { LeaveTypes } from './leave-types/leave-types.js';
export type { LeaveTypeRow } from './leave-types/leave-type-mapper.js';
// add-schedule-patterns (design D1 · D8): the booking port — declared here, implemented by `booking`, which
// registers it through `BookingsOutsideShift.use` — and the warning of a shift change.
export type { BookedBlock, BookedBlocksPort } from './bookings/booked-blocks.js';
export { BookingsOutsideShift } from './bookings/bookings-outside-shift.js';
// add-schedule-roster (design D1): the re-detection seam that shift writes and leave writes call.
export { AttendanceDetector, type RedetectInput } from './attendance/attendance-detector.js';
// add-website-management (design D1): where employees work on a day — first merge creates it.
export { TodayShifts } from './shifts/today-shifts.js';
