import 'reflect-metadata';

import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { describe, expect, it } from 'vitest';

import { ACCESS_METADATA } from '../../../common/access/public.decorator.js';
import { RolesController } from './roles.controller.js';

// add-role-permission-matrix task 2.5 — the seven role routes of design D2, each with exactly one access
// declaration (API-PERM-02), read from the decorators' metadata: no database, no application start.

const VERBS: Record<number, string> = {
  [RequestMethod.GET]: 'GET',
  [RequestMethod.POST]: 'POST',
  [RequestMethod.PUT]: 'PUT',
  [RequestMethod.PATCH]: 'PATCH',
};

const prototype = RolesController.prototype as unknown as Record<string, unknown>;
const ROUTES = Object.getOwnPropertyNames(prototype)
  .map((name) => prototype[name])
  .filter((handler): handler is object => typeof handler === 'function')
  .filter((handler) => Reflect.hasMetadata(METHOD_METADATA, handler))
  .map((handler) => {
    const base = String(Reflect.getMetadata(PATH_METADATA, RolesController));
    const method = Number(Reflect.getMetadata(METHOD_METADATA, handler));
    return {
      route: `${VERBS[method] ?? '?'} /${base}/${String(Reflect.getMetadata(PATH_METADATA, handler))}`,
      access: Reflect.getMetadata(ACCESS_METADATA, handler) as unknown,
    };
  });

describe('add-role-permission-matrix · the role read routes (design D2)', () => {
  it('has 7 routes, each with exactly one access declaration', () => {
    expect(ROUTES).toHaveLength(7);
    for (const { access } of ROUTES) expect(access).toBeTypeOf('object');
  });

  it('declares each route as the table of D2 says', () => {
    expect(Object.fromEntries(ROUTES.map((entry) => [entry.route, entry.access]))).toStrictEqual({
      'GET /v1/permissions': { kind: 'canView', module: 'role', or: ['employee.view'] },
      'GET /v1/roles': { kind: 'canView', module: 'role', or: ['employee.view'] },
      'GET /v1/roles/:id': { kind: 'canView', module: 'role' },
      // The writes are company master (P1-RULE-13): the code at company scope.
      'POST /v1/roles': { kind: 'can', code: 'role.create', level: 'company' },
      'PATCH /v1/roles/:id': { kind: 'can', code: 'role.update', level: 'company' },
      'PUT /v1/roles/:id/permissions': { kind: 'can', code: 'role.update', level: 'company' },
      'POST /v1/roles/:id/archive': { kind: 'can', code: 'role.delete', level: 'company' },
    });
  });
});
