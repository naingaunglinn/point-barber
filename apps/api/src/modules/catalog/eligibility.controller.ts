import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import {
  type EligibilityMatrix,
  type EligibilityMatrixQuery,
  type EligibilitySetRequest,
  type EligibilitySetResponse,
  type EmployeeEligibilities as EmployeeEligibilitiesDto,
  type EmployeeEligibilitiesQuery,
  eligibilityMatrixQuerySchema,
  eligibilitySetRequestSchema,
  employeeEligibilitiesQuerySchema,
} from '@point/shared';

import { AccessContext } from '../../common/access/access-context.js';
import { Can, CanView } from '../../common/access/declarations.js';
import { PrismaService } from '../../common/database/prisma.service.js';
import { RequestContext } from '../../common/http/request-context.js';
import { ZBody, ZQuery } from '../../common/http/zod-validation.pipe.js';
import { DisplayNames } from '../people/index.js';
import { Audited } from '../platform/index.js';
import { EmployeeEligibilities } from './eligibility/employee-eligibilities.js';
import { EligibilityMatrixReader } from './eligibility/eligibility-matrix.js';
import { ELIGIBILITY_SET, EligibilityWriter } from './eligibility/eligibility-writer.js';

// P2.ELG.01 – 03 (add-service-eligibility design D2 · API-PERM-02 — one declaration each): the matrix and
// an employee's rows are management reads (`eligibility.view⁺`); the bulk set is `eligibility.update`
// for the branch of the path only (owner EL2). A branch the holder does not cover is 404 for a read and
// 403 for the write (API-PERM-03 v1.6 · API-PERM-07).
@Controller('v1')
export class EligibilityController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly matrix: EligibilityMatrixReader,
    private readonly writer: EligibilityWriter,
    private readonly employeeRows: EmployeeEligibilities,
    private readonly names: DisplayNames,
  ) {}

  /** P2.ELG.01 — one branch as of a date. */
  @Get('branches/:id/eligibilities')
  @CanView('eligibility', { branch: 'params.id' })
  async read(
    @Param('id') id: string,
    @ZQuery(eligibilityMatrixQuerySchema) query: EligibilityMatrixQuery,
  ): Promise<EligibilityMatrix> {
    await this.matrix.requireBranch(id);
    return this.matrix.read(
      this.prisma,
      { ...query, branch_id: id },
      await this.names.callerLocale(),
    );
  }

  /** P2.ELG.02 — the bulk set from `effective_from`; the cells it does not list are untouched. */
  @Post('branches/:id/eligibilities/set')
  @HttpCode(200)
  @Can('eligibility.update', { branch: 'params.id' })
  @Audited({ actions: [ELIGIBILITY_SET] })
  set(
    @Param('id') id: string,
    @ZBody(eligibilitySetRequestSchema) body: EligibilitySetRequest,
  ): Promise<EligibilitySetResponse> {
    return this.writer.set(id, body);
  }

  /**
   * P2.ELG.03 — the employee's rows. The guard has decided: the employee themself, or a holder whose
   * grant overlaps the employee's active assignments (else 404, or 403 without a code). The holder
   * sees the branches the grants cover, the employee every branch (readings 5 and 6).
   */
  @Get('employees/:id/eligibilities')
  @CanView('eligibility', { target: 'employee:id', orSelf: 'employee.id' })
  list(
    @Param('id') id: string,
    @ZQuery(employeeEligibilitiesQuerySchema) query: EmployeeEligibilitiesQuery,
  ): Promise<EmployeeEligibilitiesDto> {
    const own = RequestContext.current()?.employee_id?.toLowerCase() === id.toLowerCase();
    const scope = own ? null : AccessContext.requireViewScope('eligibility');
    return this.employeeRows.list(this.prisma, {
      employee_id: id,
      as_of: query.as_of,
      include_history: query.include_history,
      branches: scope === null || scope.all ? 'all' : [...scope.branchIds],
    });
  }
}
