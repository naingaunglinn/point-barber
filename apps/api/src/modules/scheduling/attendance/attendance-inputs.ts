import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type {
  AttendanceExceptionRow,
  AttendanceInputs,
  AttendanceRecordRow,
  InputRange,
} from '../../payroll/index.js';
import { PayrollInputsRepository } from '../repositories/payroll-inputs.repository.js';

// `AttendancePayrollInputs` — the `AttendanceInputs` port of `payroll` (add-payroll-runs design D1 · task 3.5,
// written here for Dev 1's review: #48's reads serve the P5.EXC endpoints and name no `AttendanceInputs`).
// Registered in `SchedulingModule.onModuleInit`; one statement each, coordinates never selected (CG-SEC-07).
@Injectable()
export class AttendancePayrollInputs implements AttendanceInputs {
  constructor(private readonly repository: PayrollInputsRepository) {}

  exceptions(tx: Tx, range: InputRange): Promise<readonly AttendanceExceptionRow[]> {
    return this.repository.exceptions(tx, range.from, range.to);
  }

  records(tx: Tx, range: InputRange): Promise<readonly AttendanceRecordRow[]> {
    return this.repository.records(tx, range.from, range.to);
  }
}
