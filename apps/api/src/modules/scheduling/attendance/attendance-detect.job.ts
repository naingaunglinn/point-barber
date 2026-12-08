import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { AttendanceDetection } from './attendance-detection.js';

// The job `attendance.detect_exceptions` (ADR-002 · add-attendance-records design D6 · P5-RULE-14): one queue,
// two schedules told apart by the `mode` of their data — `every15` (ABSENT, then the automatic clock-out) and
// `endOfDay` (INCOMPLETE for today). The crons are the two entries of `JOB_CATALOGUE`, in Myanmar time (the
// `Jobs` default).

export const ATTENDANCE_DETECT = 'attendance.detect_exceptions';
export const ATTENDANCE_DETECT_EVERY_15 = '*/15 * * * *';
export const ATTENDANCE_DETECT_END_OF_DAY = '55 23 * * *';

const dataSchema = z.strictObject({ mode: z.enum(['every15', 'endOfDay']) });
export type AttendanceDetectMode = z.infer<typeof dataSchema>['mode'];

@Injectable()
export class AttendanceDetectJob {
  constructor(private readonly detection: AttendanceDetection) {}

  async run(raw: unknown): Promise<void> {
    const { mode } = dataSchema.parse(raw);
    if (mode === 'endOfDay') {
      await this.detection.flagIncomplete();
      return;
    }
    // The absences first: a failing run still lets the automatic clock-out try, then the job fails so pg-boss retries.
    const failures: unknown[] = [];
    for (const step of [
      () => this.detection.detectAbsences(),
      () => this.detection.autoClockOut(),
    ]) {
      try {
        await step();
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length > 0)
      throw new AggregateError(failures, 'attendance.detect_exceptions: every15 failed');
  }
}
