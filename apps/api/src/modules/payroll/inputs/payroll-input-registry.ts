import { Injectable } from '@nestjs/common';

import type {
  AttendanceInputs,
  ClosingGate,
  LeaveInputs,
  SalesInputs,
  ScheduleInputs,
} from './payroll-input-ports.js';

// Where `sales`, `scheduling` and `cash-closing` register their ports at start-up (design D1), as
// `CommissionRegistry` does for `commission`. A required port that is missing is a wiring error and throws
// at first use, naming the port; `ClosingGate` is optional until row 44 and its absence only omits the
// `closings_open` warning.
@Injectable()
export class PayrollInputRegistry {
  private salesPort: SalesInputs | undefined;
  private attendancePort: AttendanceInputs | undefined;
  private schedulePort: ScheduleInputs | undefined;
  private leavePort: LeaveInputs | undefined;
  private closingPort: ClosingGate | undefined;

  useSales(port: SalesInputs): void {
    this.salesPort = port;
  }

  useAttendance(port: AttendanceInputs): void {
    this.attendancePort = port;
  }

  useSchedule(port: ScheduleInputs): void {
    this.schedulePort = port;
  }

  useLeave(port: LeaveInputs): void {
    this.leavePort = port;
  }

  useClosings(port: ClosingGate): void {
    this.closingPort = port;
  }

  get sales(): SalesInputs {
    if (this.salesPort === undefined) {
      throw new Error('No SalesInputs registered (SalesModule not loaded)');
    }
    return this.salesPort;
  }

  get attendance(): AttendanceInputs {
    if (this.attendancePort === undefined) {
      throw new Error('No AttendanceInputs registered (SchedulingModule not loaded)');
    }
    return this.attendancePort;
  }

  get schedule(): ScheduleInputs {
    if (this.schedulePort === undefined) {
      throw new Error('No ScheduleInputs registered (SchedulingModule not loaded)');
    }
    return this.schedulePort;
  }

  get leave(): LeaveInputs {
    if (this.leavePort === undefined) {
      throw new Error('No LeaveInputs registered (SchedulingModule not loaded)');
    }
    return this.leavePort;
  }

  /** Undefined until `cash-closing` (row 44) registers; the caller then omits `closings_open`. */
  get closings(): ClosingGate | undefined {
    return this.closingPort;
  }
}
