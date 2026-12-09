import 'reflect-metadata';

import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { describe, expect, it } from 'vitest';

import { ACCESS_METADATA } from '../../../common/access/public.decorator.js';
import { EmployeeRolesController } from './employee-roles.controller.js';

// add-role-permission-matrix tasks 5.3 / 5.8 / 5.15 — the three role routes of an employee, each with exactly one access
// declaration (API-PERM-02), read from the decorators' metadata: no database, no application start.

const VERBS: Record<number, string> = {
  [RequestMethod.GET]: 'GET',
  [RequestMethod.POST]: 'POST',
  [RequestMethod.PUT]: 'PUT',
  [RequestMethod.PATCH]: 'PATCH',
};

const prototype = EmployeeRolesController.prototype as unknown as Record<string, unknown>;
const ROUTES = Object.getOwnPropertyNames(prototype)
  .map((name) => prototype[name])
  .filter((handler): handler is object => typeof handler === 'function')
  .filter((handler) => Reflect.hasMetadata(METHOD_METADATA, handler))
  .map((handler) => {
    const base = String(Reflect.getMetadata(PATH_METADATA, EmployeeRolesController));
    const method = Number(Reflect.getMetadata(METHOD_METADATA, handler));
    return {
      route: `${VERBS[method] ?? '?'} /${base}/${String(Reflect.getMetadata(PATH_METADATA, handler))}`,
      access: Reflect.getMetadata(ACCESS_METADATA, handler) as unknown,
    };
  });

describe('add-role-permission-matrix · the role read routes (design D2)', () => {
  it('has 3 routes, each with exactly one access declaration', () => {
    expect(ROUTES).toHaveLength(3);
    for (const { access } of ROUTES) expect(access).toBeTypeOf('object');
  });

  it('declares each route as the table of D2 says', () => {
    expect(Object.fromEntries(ROUTES.map((entry) => [entry.route, entry.access]))).toStrictEqual({
      'GET /v1/employees/:id/roles': {
        kind: 'canView',
        module: 'employee',
        target: 'employee:id',
        orSelf: 'employee.id',
      },
      'POST /v1/employees/:id/roles': {
        kind: 'can',
        code: 'role.assign',
        branch: 'body.branch_ids[]',
        target: 'employee:id',
      },
      'POST /v1/employees/:id/roles/:assignment_id/revoke': {
        kind: 'can',
        code: 'role.assign',
        branch: 'params.assignment_id→entity.branch_ids',
        target: 'employee:id',
      },
    });
  });
});
