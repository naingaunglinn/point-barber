import { Controller, Get } from '@nestjs/common';
import { type EmployeePickDto, type PickableQuery, pickableQuerySchema } from '@point/shared';

import { AccessContext } from '../../../common/access/access-context.js';
import { Staff } from '../../../common/access/declarations.js';
import { toReadScope } from '../../../common/access/read-scope.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { EmployeePicker } from './employee-picker.js';

// P1.EMP.09 — the employee picker (add-service-prices design D8). Listed in `PeopleModule` before
// `EmployeesController`, whose `GET /v1/employees/:id` would otherwise take `pickable` for an employee id.
@Controller('v1/employees/pickable')
export class EmployeePickerController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly picker: EmployeePicker,
  ) {}

  /** Any signed-in staff member; a branch outside the caller's read scope answers an empty list. */
  @Get()
  @Staff()
  async list(
    @ZQuery(pickableQuerySchema) query: PickableQuery,
  ): Promise<{ items: EmployeePickDto[] }> {
    return {
      items: await this.picker.list(this.prisma, query, toReadScope(AccessContext.scope())),
    };
  }
}
