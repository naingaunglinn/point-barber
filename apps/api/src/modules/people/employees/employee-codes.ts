import { Injectable } from '@nestjs/common';
import { EMPLOYEE_CODE_FORMAT_DEFAULT, nextCode, parseEmployeeCodeFormat } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { EmployeeRepository } from '../repositories/employee.repository.js';

// The employee code of a create (design D5 · D-EMP-03): the next number of the company format, read under
// the advisory lock `empcode:<company_id>` so two creates at once get two numbers. The lock sits here so
// the order of design D1 can name it (advisory `coadmin` → advisory `empcode` → branch rows → …).
@Injectable()
export class EmployeeCodes {
  constructor(private readonly employees: EmployeeRepository) {}

  /** Waits for the other creates of the company; released at commit or rollback. */
  lock(tx: Tx, companyId: string): Promise<void> {
    return this.employees.lockEmployeeCodes(tx, companyId);
  }

  /**
   * Takes the lock, reads the highest number of the format's prefix with one aggregate query and returns
   * the next code (`E010`, `PT0001`). The unique index stays the last line against a hand-typed code.
   * `format` is the company setting `employee.code_format`; the definition is not in the settings
   * catalogue yet (no plain text setting type), so the default `E###` applies until it is.
   */
  async next(
    tx: Tx,
    companyId: string,
    format: string = EMPLOYEE_CODE_FORMAT_DEFAULT,
  ): Promise<string> {
    await this.lock(tx, companyId);
    const { prefix } = parseEmployeeCodeFormat(format);
    return nextCode(format, await this.employees.highestCodeNumber(tx, companyId, prefix));
  }
}
