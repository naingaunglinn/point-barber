import { Module, type OnModuleInit } from '@nestjs/common';

import { OrSelfResolvers, TargetResolvers } from '../../common/access/resolvers.js';
import { PrismaService } from '../../common/database/prisma.service.js';
import { CatalogModule } from '../catalog/index.js';
import { PayrollInputRegistry, PayrollModule } from '../payroll/index.js';
import { PeopleModule } from '../people/index.js';
import {
  Jobs,
  PlatformModule,
  ReportRegistry,
  TodayBranchRegistry,
  WebsiteShifts,
} from '../platform/index.js';
import { AttendanceAccess } from './attendance/attendance-access.js';
import { AttendanceLeaveReport } from './attendance/reports/attendance-leave.report.js';
import { AttendanceReportRepository } from './repositories/attendance-report.repository.js';
import { AttendanceDetection } from './attendance/attendance-detection.js';
import {
  ATTENDANCE_DETECT,
  ATTENDANCE_DETECT_END_OF_DAY,
  ATTENDANCE_DETECT_EVERY_15,
  AttendanceDetectJob,
} from './attendance/attendance-detect.job.js';
import { AttendanceDetector } from './attendance/attendance-detector.js';
import { ExceptionResolver } from './attendance/exception-resolver.js';
import { AttendanceGuardrails } from './attendance/attendance-guardrails.js';
import { AttendanceRecords } from './attendance/attendance-records.js';
import { RecordMatching } from './attendance/record-matching.js';
import { Redetection } from './attendance/redetection.js';
import { AttendanceEvents } from './attendance/attendance-events.js';
import { AttendanceExceptionsController } from './attendance/attendance-exceptions.controller.js';
import { AttendanceListView } from './attendance/attendance-list-view.js';
import { AttendanceBoard } from './attendance/attendance-board.js';
import { AttendanceReads } from './attendance/attendance-reads.js';
import { AttendanceRecordsController } from './attendance/attendance-records.controller.js';
import { AttendanceExceptions } from './attendance/attendance-exceptions.js';
import { AttendanceLock } from './attendance/attendance-lock.js';
import { AttendanceRecordView } from './attendance/attendance-record-view.js';
import { AttendancePayrollInputs } from './attendance/attendance-inputs.js';
import { AttendanceTodayBranch } from './attendance/attendance-today-branch.js';
import { Attendance } from './attendance/attendance.js';
import { BranchAttendanceQr } from './attendance/branch-attendance-qr.js';
import { BranchAttendanceQrController } from './attendance/branch-attendance-qr.controller.js';
import { ClockService } from './attendance/clock-service.js';
import { EvidenceVisitsRegistry } from './attendance/evidence-visits.js';
import { AttendanceExceptionView } from './attendance/exception-view.js';
import { MyAttendance } from './attendance/my-attendance.js';
import { MyAttendanceController } from './attendance/my-attendance.controller.js';
import { QrTokens } from './attendance/qr-tokens.js';
import { AvailabilityController } from './availability/availability.controller.js';
import { AvailabilityBusyTime } from './availability/availability-busy.js';
import { Availability } from './availability/availability.js';
import { VisitBusyRegistry } from './availability/visit-busy-port.js';
import { BookingsOutsideShift } from './bookings/bookings-outside-shift.js';
import { SchedulingPayrollInputs } from './payroll-inputs/scheduling-payroll-inputs.js';
import { PayrollInputsRepository } from './repositories/payroll-inputs.repository.js';
import { LeaveAccess } from './leave/leave-access.js';
import { LeaveAffected } from './leave/leave-affected.js';
import { LeaveEvents } from './leave/leave-events.js';
import { LeaveNotifier } from './leave/leave-notifier.js';
import { LeavesController, MyLeavesController } from './leave/leaves.controller.js';
import { Leaves } from './leave/leaves.js';
import { LeaveTypesController } from './leave-types/leave-types.controller.js';
import { LeaveTypes } from './leave-types/leave-types.js';
import { PatternSets } from './patterns/pattern-sets.js';
import { PatternValidator } from './patterns/pattern-validator.js';
import { PatternWriter } from './patterns/pattern-writer.js';
import { PatternsController } from './patterns/patterns.controller.js';
import { ScheduleLock } from './patterns/schedule-lock.js';
import { AttendanceBoardRepository } from './repositories/attendance-board.repository.js';
import { AttendanceExceptionsRepository } from './repositories/attendance-exceptions.repository.js';
import { AttendanceRepository } from './repositories/attendance.repository.js';
import { LeavesRepository } from './repositories/leaves.repository.js';
import { LeaveTypesRepository } from './repositories/leave-types.repository.js';
import { QrTokensRepository } from './repositories/qr-tokens.repository.js';
import { PatternsRepository } from './repositories/patterns.repository.js';
import { ShiftWritesRepository } from './repositories/shift-writes.repository.js';
import { ShiftsRepository } from './repositories/shifts.repository.js';
import { ConflictsReader } from './shifts/conflicts-reader.js';
import { DayResetter } from './shifts/day-reset.js';
import { GenerateNow } from './shifts/generate-now.js';
import { ManualDay } from './shifts/manual-day.js';
import { ScheduleEvents } from './shifts/schedule-events.js';
import { ShiftAccess } from './shifts/shift-access.js';
import { ShiftGenerator } from './shifts/shift-generator.js';
import { ShiftPlanner } from './shifts/shift-planner.js';
import { ShiftWriter } from './shifts/shift-writer.js';
import { ShiftWritesController } from './shifts/shift-writes.controller.js';
import {
  SHIFTS_GENERATE,
  SHIFTS_GENERATE_CRON,
  ShiftsGenerateJob,
} from './shifts/shifts-generate.job.js';
import { Roster } from './shifts/roster.js';
import { RosterReader } from './shifts/roster-reader.js';
import { MyShiftsController, ShiftsController } from './shifts/shifts.controller.js';
import { TodayShifts } from './shifts/today-shifts.js';

// Bounded context `scheduling` (ADR-001 · docs/engineering/module-map.md): Part 2 patterns, shifts,
// availability, leave · Part 5 attendance. add-schedule-patterns creates it (design D1, "Shared pieces")
// and is the first writer of `schedule_patterns` and `schedule_shifts`; its services, the lock
// `ScheduleLock` and the job `shifts.generate` join it part by part (design D11). It reads `people` and
// `platform` through their index only and never imports `booking` (design D1).
// add-leave-types (design D1): the leave-type master list — LeaveTypes and its repository.
// add-leave-requests (design D1): the leave requests — `Leaves`, `LeavesRepository`, `LeaveAccess` and the two controllers.
// add-payment-collector-picker (D4): `Attendance.openRecordsAt` — the open records of a branch (CL1).
// add-stock-levels-usage (design D9): the usage branch reads `Attendance.openRecordOf` and
// `ShiftsRepository.activeShifts`, both exported for it.
@Module({
  imports: [PlatformModule, PeopleModule, PayrollModule, CatalogModule],
  controllers: [
    AttendanceExceptionsController,
    AttendanceRecordsController,
    AvailabilityController,
    BranchAttendanceQrController,
    LeaveTypesController,
    LeavesController,
    MyLeavesController,
    MyAttendanceController,
    PatternsController,
    ShiftsController,
    MyShiftsController,
    ShiftWritesController,
  ],
  providers: [
    BranchAttendanceQr,
    QrTokens,
    QrTokensRepository,
    PatternsRepository,
    ShiftsRepository,
    PatternValidator,
    PatternSets,
    ScheduleLock,
    ShiftPlanner,
    ShiftGenerator,
    PatternWriter,
    BookingsOutsideShift,
    ScheduleEvents,
    ShiftsGenerateJob,
    GenerateNow,
    RosterReader,
    Roster,
    ConflictsReader,
    LeaveTypes,
    LeaveTypesRepository,
    Leaves,
    LeaveAffected,
    LeaveEvents,
    LeaveNotifier,
    LeaveAccess,
    LeavesRepository,
    AttendanceAccess,
    AttendanceExceptions,
    AttendanceExceptionsRepository,
    AttendanceExceptionView,
    AttendanceListView,
    AttendanceLock,
    AttendanceReads,
    AttendanceBoard,
    AttendanceBoardRepository,
    AttendanceRecordView,
    EvidenceVisitsRegistry,
    AttendanceRepository,
    AttendanceTodayBranch,
    ClockService,
    AttendanceEvents,
    MyAttendance,
    ShiftWritesRepository,
    ManualDay,
    AttendanceDetector,
    AttendanceDetection,
    AttendanceDetectJob,
    Redetection,
    AttendanceGuardrails,
    RecordMatching,
    AttendanceRecords,
    ExceptionResolver,
    ShiftWriter,
    DayResetter,
    ShiftAccess,
    Attendance,
    TodayShifts,
    VisitBusyRegistry,
    AvailabilityBusyTime,
    Availability,
    PayrollInputsRepository,
    SchedulingPayrollInputs,
    AttendancePayrollInputs,
    AttendanceReportRepository,
    AttendanceLeaveReport,
  ],
  exports: [
    LeaveTypes,
    BookingsOutsideShift,
    Attendance,
    AttendanceDetector,
    EvidenceVisitsRegistry,
    TodayShifts,
    Roster,
    ShiftsRepository,
    VisitBusyRegistry,
    Availability,
    AttendanceLeaveReport,
  ],
})
export class SchedulingModule implements OnModuleInit {
  constructor(
    private readonly jobs: Jobs,
    private readonly job: ShiftsGenerateJob,
    private readonly detectJob: AttendanceDetectJob,
    private readonly shiftAccess: ShiftAccess,
    private readonly attendanceAccess: AttendanceAccess,
    private readonly leaveAccess: LeaveAccess,
    private readonly targets: TargetResolvers,
    private readonly orSelf: OrSelfResolvers,
    private readonly websiteShifts: WebsiteShifts,
    private readonly todayShifts: TodayShifts,
    private readonly prisma: PrismaService,
    private readonly todayBranch: TodayBranchRegistry,
    private readonly attendanceTodayBranch: AttendanceTodayBranch,
    private readonly payrollInputs: PayrollInputRegistry,
    private readonly schedulingPayrollInputs: SchedulingPayrollInputs,
    private readonly attendancePayrollInputs: AttendancePayrollInputs,
    private readonly reportRegistry: ReportRegistry,
    private readonly attendanceLeaveReport: AttendanceLeaveReport,
  ) {}

  onModuleInit(): void {
    // add-reports-operations design D1: ⑧ is registered at module start by the module that owns the data.
    this.attendanceLeaveReport.register(this.reportRegistry);
    // add-attendance-clock design D1 · AC1 ★: `/me.today_branch_id` follows the open record, then the shifts.
    this.todayBranch.use(this.attendanceTodayBranch);
    // add-website-management design D8: where the team works today (P8.WEB.09).
    this.websiteShifts.use({
      branchesOf: (query) => this.todayShifts.branchesOf(this.prisma, query),
    });
    /** ADR-002 · design D5: the handler of `shifts.generate` and its nightly cron at 00:30 Myanmar time. */
    this.jobs.register<unknown>(SHIFTS_GENERATE, (data) => this.job.run(data));
    this.jobs.schedule(SHIFTS_GENERATE, SHIFTS_GENERATE_CRON);
    // add-attendance-records design D6: one queue, two schedules told apart by their `mode` data and their key.
    this.jobs.register<unknown>(ATTENDANCE_DETECT, (data) => this.detectJob.run(data));
    this.jobs.schedule(ATTENDANCE_DETECT, ATTENDANCE_DETECT_EVERY_15, {
      data: { mode: 'every15' },
      key: 'every15',
    });
    this.jobs.schedule(ATTENDANCE_DETECT, ATTENDANCE_DETECT_END_OF_DAY, {
      data: { mode: 'endOfDay' },
      key: 'endOfDay',
    });
    // add-schedule-roster design D2: the loader behind `params.id→entity.branch_id` of P2.SHF.04 / 05.
    this.shiftAccess.register(this.targets);
    // add-attendance-records design D1: the loaders behind `params.id→entity.branch_id` of P5.ATR.02 – 06 and P5.EXC.02.
    this.attendanceAccess.register(this.targets);
    // add-leave-requests design D1: the loader behind `params.id→entity.branch_ids` of P2.LV.04 – 09 and the
    // orSelf resolver `leave.parties`.
    this.leaveAccess.register(this.targets, this.orSelf);
    // add-payroll-runs design D1: `payroll` declares the ports, `scheduling` implements and registers three.
    this.payrollInputs.useSchedule(this.schedulingPayrollInputs);
    this.payrollInputs.useLeave(this.schedulingPayrollInputs);
    this.payrollInputs.useAttendance(this.attendancePayrollInputs);
  }
}
