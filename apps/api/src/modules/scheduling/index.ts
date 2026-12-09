// Public surface of the `scheduling` module (CG-ARCH-01 · ADR-001 rule 1).
export { SchedulingModule } from './scheduling.module.js';
// add-reports-operations part D (design D4 · Interfaces): report ⑧; `dayFigures` is what row 65 reads for `attendance_today`.
export { AttendanceLeaveReport } from './attendance/reports/attendance-leave.report.js';
// add-leave-types (design D1): the leave-type service — `lockActive(tx, id)` is the type lock of
// add-leave-requests (#32) — and the row it answers.
export { LeaveTypes } from './leave-types/leave-types.js';
export type { LeaveTypeRow } from './leave-types/leave-type-mapper.js';
// add-schedule-patterns (design D1 · D8): the booking port — declared here, implemented by `booking`, which
// registers it through `BookingsOutsideShift.use` — and the warning of a shift change.
export type {
  BookedBlock,
  BookedBlocksPort,
  BookedItem,
  BranchBookedBlock,
} from './bookings/booked-blocks.js';
export { BookingsOutsideShift } from './bookings/bookings-outside-shift.js';
// add-payment-collector-picker (design D4 · owner CL1): the open attendance records of a branch — the
// read of add-attendance-clock (#47), created here until #47 merges.
export { Attendance } from './attendance/attendance.js';
export type { OpenAttendanceRecord } from './repositories/attendance.repository.js';
// add-schedule-roster (design D1): the re-detection seam that shift writes and leave writes call.
export { AttendanceDetector, type RedetectInput } from './attendance/attendance-detector.js';
// add-website-management (design D1): where employees work on a day — first merge creates it.
export { TodayShifts } from './shifts/today-shifts.js';
// add-stock-levels-usage (design D9 · SL1 ★): the open clock-in record of an employee (`Attendance.openRecordOf`),
// named exactly as add-attendance-clock (#47) names it.
export type { EmployeeOpenRecord } from './repositories/attendance.repository.js';
// add-stock-levels-usage (design D9 · SL1 ★): the active shifts of employees — first merge creates it, exactly as
// add-schedule-patterns (design D2 · D7) names it; the roster reads of add-schedule-patterns A6 sit beside it.
export { type ActiveShift, ShiftsRepository } from './repositories/shifts.repository.js';
// add-attendance-records (design D1 · D13): the evidence panel's visits — declared here, implemented by `delivery`
// (`Visits.evidenceOf`) and registered at start-up, so `scheduling` never imports `delivery`.
export {
  type EvidenceVisit,
  type EvidenceVisitsPort,
  type EvidenceVisitsQuery,
  EvidenceVisitsRegistry,
} from './attendance/evidence-visits.js';
// add-availability-lookup (design D1): the port to the in-progress visits — declared here, implemented by `delivery`.
export {
  type InProgressVisit,
  type VisitBusyPort,
  VisitBusyRegistry,
} from './availability/visit-busy-port.js';
// add-availability-lookup (design D3 · D11 part A4): the function every booking path calls, and what it answers.
export { Availability } from './availability/availability.js';
// add-public-booking-modal (design D5): the request items of a lookup and the wire form of its answers; the reschedule
// reads (add-booking-reschedule-cancel) answer the same wire form.
export { askedOf, itemsOf, toDatesDto, toSlotsDto } from './availability/availability-dto.js';
export type {
  AvailabilityDay,
  AvailabilityDays,
  AvailabilityItem,
  FixedAvailabilityItem,
  AvailabilityQuery,
  AvailabilitySlots,
  AvailabilityStart,
  NextAvailable,
  Unqualified,
} from './availability/availability-types.js';
// add-booking-calendar (design D1 · task 2.1): who works at a branch on a range of dates — the calendar feed's shown employees.
export { Roster } from './shifts/roster.js';
