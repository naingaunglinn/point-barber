import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type {
  InputRange,
  LeaveInputs,
  LeaveRow,
  ScheduleInputs,
  ShiftRow,
} from '../../payroll/index.js';
import { PayrollInputsRepository } from '../repositories/payroll-inputs.repository.js';

// `SchedulingPayrollInputs` — the `ScheduleInputs` and `LeaveInputs` ports of `payroll` (add-payroll-runs
// design D1 · task 3.4), registered in `SchedulingModule.onModuleInit`; one statement each.
@Injectable()
export class SchedulingPayrollInputs implements ScheduleInputs, LeaveInputs {
  constructor(private readonly repository: PayrollInputsRepository) {}

  shifts(tx: Tx, range: InputRange): Promise<readonly ShiftRow[]> {
    return this.repository.shifts(tx, range.from, range.to);
  }

  leaves(tx: Tx, range: InputRange): Promise<readonly LeaveRow[]> {
    return this.repository.leaves(tx, range.from, range.to);
  }
}
