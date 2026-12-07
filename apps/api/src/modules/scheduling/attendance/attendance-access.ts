import { Injectable } from '@nestjs/common';

import { type LoadedTarget, TargetResolvers, routeKey } from '../../../common/access/resolvers.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { AttendanceExceptionsRepository } from '../repositories/attendance-exceptions.repository.js';
import { AttendanceRepository } from '../repositories/attendance.repository.js';

// The record and exception loaders of the access guard (add-attendance-records design D1 · API-PERM-02 · ADR-012):
// P5.ATR.02 – 06 name `params.id→entity.branch_id` of the record, P5.EXC.02 that of the exception. An id that is no
// UUID or that no row has is a missing row — 404 `not_found` before the access decision; a branch the caller's
// code does not cover is the guard's answer: 404 for a read (P5.ATR.02), 403 `forbidden` for a change
// (API-PERM-03 · spec "Another branch" of P5.EXC.02).

export const RECORD_ROUTES = [
  routeKey('GET', '/v1/attendance/records/:id'),
  routeKey('PATCH', '/v1/attendance/records/:id'),
  routeKey('POST', '/v1/attendance/records/:id/clock-out'),
  routeKey('POST', '/v1/attendance/records/:id/void'),
];
export const EXCEPTION_ROUTES = [routeKey('POST', '/v1/attendance/exceptions/:id/resolve')];

@Injectable()
export class AttendanceAccess {
  constructor(
    private readonly prisma: PrismaService,
    private readonly records: AttendanceRepository,
    private readonly exceptions: AttendanceExceptionsRepository,
  ) {}

  register(targets: TargetResolvers): void {
    targets.register(RECORD_ROUTES, (id) => this.record(id));
    targets.register(EXCEPTION_ROUTES, (id) => this.exception(id));
  }

  async record(id: string): Promise<LoadedTarget | null> {
    if (!isUuid(id)) return null;
    const keys = await this.records.keysOf(this.prisma, id);
    return keys === null ? null : { branch_ids: [keys.branch_id], employee_id: keys.employee_id };
  }

  async exception(id: string): Promise<LoadedTarget | null> {
    if (!isUuid(id)) return null;
    const branchId = await this.exceptions.branchOf(this.prisma, id);
    return branchId === null ? null : { branch_ids: [branchId] };
  }
}
