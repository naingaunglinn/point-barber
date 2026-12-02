import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { ScopeType } from '@point/shared';
import { describe, expect, it } from 'vitest';

import type { Clock } from '../clock/clock.js';
import type { AppConfig } from '../config/config.js';
import { RequestContext } from '../http/request-context.js';
import { AccessGuard } from './access.guard.js';
import type { AccessDeclaration } from './declarations.js';
import { type AssignmentRow, type GrantSource, type GrantSourceRows } from './grant-set.js';
import { EMPLOYEE_TARGET, OrSelfResolvers, TargetResolvers } from './resolvers.js';

// add-leave-requests task 2.1 — design D4 (extends foundation D11): `employee:body.<field>?` reads the
// employee from the body and a trailing `?` means "absent = the caller's own employee"; the orSelf path
// `body.<field>?` then matches. P2.LV.03 · P1-RULE-11.

const B1 = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e01';
const B3 = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e03';
const AUNG = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e14';
const MIN = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e15';
const UNKNOWN = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70';

const CREATE: AccessDeclaration = {
  kind: 'can',
  code: 'leave.create',
  target: 'employee:body.employee_id?',
  orSelf: 'body.employee_id?',
};

const row = (code: string, scope: number, branchIds: string[]): AssignmentRow => ({
  code,
  module: code.split('.')[0] ?? code,
  scope_type: scope,
  revoked_at: null,
  permission_archived_at: null,
  role_archived_at: null,
  role_status: 1,
  branch_ids: branchIds,
});

/** Branches of the people in the fixture: Ko Aung and Ko Min at B3, nobody known else; an empty list for Ko Naing. */
const BRANCHES_OF: Record<string, string[]> = { [AUNG]: [B3], [MIN]: [B3] };

function guardFor(declaration: AccessDeclaration, rows: GrantSourceRows) {
  const targets = new TargetResolvers();
  targets.register(EMPLOYEE_TARGET, async (id) => {
    const branches = BRANCHES_OF[id];
    return branches === undefined ? null : { branch_ids: branches, match: 'any', id };
  });
  const guard = new AccessGuard(
    { getAllAndOverride: () => declaration } as unknown as Reflector,
    { rowsFor: async () => rows } as unknown as GrantSource,
    targets,
    new OrSelfResolvers(),
    { now: () => new Date('2026-10-05T10:00:00+06:30') } as unknown as Clock,
    {} as unknown as AppConfig,
  );
  return (body: unknown, caller: string) => {
    const req = { method: 'POST', body, query: {}, params: {}, path: '/v1/leaves' };
    const context = {
      getHandler: () => undefined,
      getClass: () => undefined,
      switchToHttp: () => ({ getRequest: () => req }),
    } as unknown as ExecutionContext;
    return RequestContext.run(
      { request_id: 'r', user_id: `user-${caller}`, employee_id: caller },
      () => guard.canActivate(context),
    );
  };
}

const NO_CODE: GrantSourceRows = { assignments: [], branches: [] };
const manager = (scope: number, branchIds: string[]): GrantSourceRows => ({
  assignments: [row('leave.create', scope, branchIds)],
  branches: [],
});
const body = (members: Record<string, unknown> = {}) => ({ leave_type_id: 'x', ...members });

describe('add-leave-requests · leave · the employee target of a create (task 2.1 · D4)', () => {
  it('an absent employee_id is the caller themselves: allowed with no code', async () => {
    const call = guardFor(CREATE, NO_CODE);
    await expect(call(body(), AUNG)).resolves.toBe(true);
    await expect(call(body({ employee_id: null }), AUNG)).resolves.toBe(true);
    await expect(call(body({ employee_id: '' }), AUNG)).resolves.toBe(true);
  });

  it('the caller’s own id is allowed with no code', async () => {
    await expect(guardFor(CREATE, NO_CODE)(body({ employee_id: AUNG }), AUNG)).resolves.toBe(true);
  });

  it('another employee without the code → 403 forbidden, context.required leave.create', async () => {
    await expect(guardFor(CREATE, NO_CODE)(body({ employee_id: MIN }), AUNG)).rejects.toMatchObject(
      {
        status: 403,
        code: 'forbidden',
        options: { context: { required: 'leave.create' } },
      },
    );
  });

  it('a holder whose scope covers one of the employee’s branches → allowed', async () => {
    const call = guardFor(CREATE, manager(ScopeType.BRANCHES, [B3]));
    await expect(
      call(body({ employee_id: MIN }), '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e12'),
    ).resolves.toBe(true);
  });

  it('a holder whose scope does not cover the employee → 403 forbidden', async () => {
    const call = guardFor(CREATE, manager(ScopeType.BRANCHES, [B1]));
    await expect(
      call(body({ employee_id: MIN }), '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e13'),
    ).rejects.toMatchObject({ status: 403, code: 'forbidden' });
  });

  it('an unknown employee_id → 404 not_found for a holder at company scope, 403 for a caller without the code', async () => {
    const company = guardFor(CREATE, manager(ScopeType.COMPANY, []));
    await expect(company(body({ employee_id: UNKNOWN }), AUNG)).rejects.toMatchObject({
      status: 404,
      code: 'not_found',
    });
    await expect(
      guardFor(CREATE, NO_CODE)(body({ employee_id: UNKNOWN }), AUNG),
    ).rejects.toMatchObject({ status: 403, code: 'forbidden' });
  });

  it('a holder who leaves employee_id out asks for their own leave and is allowed', async () => {
    const call = guardFor(CREATE, manager(ScopeType.BRANCHES, [B3]));
    await expect(call(body(), AUNG)).resolves.toBe(true);
  });

  it('without the `?` a missing employee stays a missing target (the form of add-schedule-roster is unchanged)', async () => {
    const strict: AccessDeclaration = {
      kind: 'can',
      code: 'leave.create',
      target: 'employee:body.employee_id',
    };
    await expect(
      guardFor(strict, manager(ScopeType.COMPANY, []))(body(), AUNG),
    ).rejects.toMatchObject({
      status: 404,
    });
  });
});
