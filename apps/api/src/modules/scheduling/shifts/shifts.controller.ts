import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import {
  type Conflicts,
  type ConflictsQuery,
  type GenerateRequest,
  type Roster,
  type RosterQuery,
  conflictsQuerySchema,
  generateRequestSchema,
  rosterQuerySchema,
} from '@point/shared';

import { AccessContext } from '../../../common/access/access-context.js';
import { Can, CanView, Self, Staff } from '../../../common/access/declarations.js';
import { inReadScope, toReadScope } from '../../../common/access/read-scope.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { callerGrants } from '../patterns/caller-grants.js';
import { ConflictsReader } from './conflicts-reader.js';
import { GenerateNow } from './generate-now.js';
import { RosterReader } from './roster-reader.js';
import { SCHEDULE_GENERATE } from './shifts-generate.job.js';

// P2.SHF.06 (design D2 — one access declaration, API-PERM-02): `schedule.update` for the branch of the body;
// the handler answers 202 `{ job_id }`. P2.SHF.01 (`@Staff()` — any signed-in staff, within the read scope)
// and P2.SHF.02 (`@Self()` — the caller's own employee) are the reads of part A6.
@Controller('v1/schedule')
export class ShiftsController {
  constructor(
    private readonly generateNow: GenerateNow,
    private readonly roster: RosterReader,
    private readonly conflicts: ConflictsReader,
    private readonly prisma: PrismaService,
  ) {}

  /** P2.SHF.01 — the shifts, closures and leaves of `from` … `to` (≤ 42 dates) within the read scope. */
  @Get('shifts')
  @Staff()
  shifts(@ZQuery(rosterQuerySchema) query: RosterQuery): Promise<Roster> {
    return this.roster.read(this.prisma, query, toReadScope(AccessContext.scope()));
  }

  /**
   * P2.SHF.07 — `schedule.view⁺` (any `schedule.*` code), a list: a branch outside the caller's read scope
   * answers `items` = [] and no code answers 403 (design D2). Bookings are only read.
   */
  @Get('conflicts')
  @CanView('schedule')
  async listConflicts(@ZQuery(conflictsQuerySchema) query: ConflictsQuery): Promise<Conflicts> {
    if (!inReadScope(toReadScope(AccessContext.scope()), query.branch_id)) return { items: [] };
    return { items: await this.conflicts.read(this.prisma, query) };
  }

  /** P2.SHF.06 — queue `shifts.generate` for the branch's employees the caller's grants cover. */
  @Post('generate')
  @HttpCode(202)
  @Can('schedule.update', { branch: 'body.branch_id' })
  @Audited({ actions: [SCHEDULE_GENERATE] })
  generate(@ZBody(generateRequestSchema) body: GenerateRequest): Promise<{ job_id: string }> {
    return this.generateNow.request(body, callerGrants());
  }
}

// P2.SHF.02 — "My schedule": the caller's own shifts at every branch, none redacted (design D7).
@Controller('v1/me/shifts')
export class MyShiftsController {
  constructor(
    private readonly roster: RosterReader,
    private readonly prisma: PrismaService,
  ) {}

  @Get()
  @Self()
  read(@ZQuery(rosterQuerySchema) query: RosterQuery): Promise<Roster> {
    const employeeId = RequestContext.current()?.employee_id;
    if (employeeId === undefined) return Promise.resolve({ items: [], leaves: [], closures: [] });
    return this.roster.readOwn(this.prisma, employeeId, query);
  }
}
