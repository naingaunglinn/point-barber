import { Module, type OnModuleInit } from '@nestjs/common';

import { PeopleModule } from '../people/index.js';
import { PrismaService } from '../../common/database/prisma.service.js';
import { PlatformModule, WebsiteShifts } from '../platform/index.js';
import { AttendanceDetector } from './attendance/attendance-detector.js';
import { BranchAttendanceQr } from './attendance/branch-attendance-qr.js';
import { BranchAttendanceQrController } from './attendance/branch-attendance-qr.controller.js';
import { QrTokens } from './attendance/qr-tokens.js';
import { LeaveTypesController } from './leave-types/leave-types.controller.js';
import { LeaveTypes } from './leave-types/leave-types.js';
import { Attendance } from './attendance/attendance.js';
import { PatternSets } from './patterns/pattern-sets.js';
import { PatternValidator } from './patterns/pattern-validator.js';
import { PatternWriter } from './patterns/pattern-writer.js';
import { PatternsController } from './patterns/patterns.controller.js';
import { ScheduleLock } from './patterns/schedule-lock.js';
import { AttendanceRepository } from './repositories/attendance.repository.js';
import { LeaveTypesRepository } from './repositories/leave-types.repository.js';
import { QrTokensRepository } from './repositories/qr-tokens.repository.js';
import { PatternsRepository } from './repositories/patterns.repository.js';
import { ShiftsRepository } from './repositories/shifts.repository.js';
import { ShiftGenerator } from './shifts/shift-generator.js';
import { ShiftPlanner } from './shifts/shift-planner.js';
import { TodayShifts } from './shifts/today-shifts.js';

// Bounded context `scheduling` (ADR-001 · docs/engineering/module-map.md): Part 2 patterns, shifts,
// availability, leave · Part 5 attendance. add-schedule-patterns creates it (design D1, "Shared pieces")
// and is the first writer of `schedule_patterns` and `schedule_shifts`; its services, the lock
// `ScheduleLock` and the job `shifts.generate` join it part by part (design D11). It reads `people` and
// `platform` through their index only and never imports `booking` (design D1).
// add-leave-types (design D1): the leave-type master list — LeaveTypes and its repository.
// add-attendance-clock (design D1): the branch QR — QrTokens, its repository and the three endpoints; the
// `AttendanceDetector` seam (#85's file).
// add-payment-collector-picker (D4): `Attendance.openRecordsAt` — the open records of a branch (CL1).
@Module({
  imports: [PlatformModule, PeopleModule],
  controllers: [BranchAttendanceQrController, LeaveTypesController, PatternsController],
  providers: [
    AttendanceDetector,
    BranchAttendanceQr,
    PatternsRepository,
    QrTokens,
    QrTokensRepository,
    ShiftsRepository,
    PatternValidator,
    PatternSets,
    ScheduleLock,
    ShiftPlanner,
    ShiftGenerator,
    PatternWriter,
    LeaveTypes,
    LeaveTypesRepository,
    AttendanceRepository,
    Attendance,
    TodayShifts,
  ],
  exports: [LeaveTypes, Attendance, TodayShifts],
})
export class SchedulingModule implements OnModuleInit {
  constructor(
    private readonly websiteShifts: WebsiteShifts,
    private readonly todayShifts: TodayShifts,
    private readonly prisma: PrismaService,
  ) {}

  onModuleInit(): void {
    // add-website-management design D8: where the team works today (P8.WEB.09).
    this.websiteShifts.use({
      branchesOf: (query) => this.todayShifts.branchesOf(this.prisma, query),
    });
  }
}
