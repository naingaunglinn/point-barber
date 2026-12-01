import 'reflect-metadata';

import { HTTP_CODE_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { RequestMethod } from '@nestjs/common';
import { ErrorCode, RoleStatus, ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { describe, expect, it } from 'vitest';

import { type Target, decide } from '../../common/access/decide.js';
import type { CanDeclaration, CanViewDeclaration } from '../../common/access/declarations.js';
import { type AssignmentRow, GrantSet } from '../../common/access/grant-set.js';
import { parseBranchPath } from '../../common/access/paths.js';
import { ACCESS_METADATA } from '../../common/access/public.decorator.js';
import { EligibilityController } from './eligibility.controller.js';

// add-service-eligibility tasks 3.5 / 3.9 / 3.14 (declarations) — the three routes of P2.ELG.01 – 03 with
// the one access declaration of design D2 (API-PERM-02), read from the decorators' metadata: no database,
// no application start. Then the scope rules the declarations alone decide (owner EL2 · API-PERM-03 /
// 07): who may read and who may write which branch. The same rules through HTTP: eligibility-access.int.test.ts.
const METHODS: Record<number, string> = {
  [RequestMethod.GET]: 'GET',
  [RequestMethod.POST]: 'POST',
};

interface Route {
  readonly route: string;
  readonly status: number | undefined;
  readonly access: unknown;
}

function routesOf(controller: typeof EligibilityController): Route[] {
  const base = String(Reflect.getMetadata(PATH_METADATA, controller));
  const prototype = controller.prototype as unknown as Record<string, unknown>;
  return Object.getOwnPropertyNames(prototype)
    .map((name) => prototype[name])
    .filter((handler): handler is object => typeof handler === 'function')
    .filter((handler) => Reflect.hasMetadata(METHOD_METADATA, handler))
    .map((handler) => ({
      route: `${METHODS[Number(Reflect.getMetadata(METHOD_METADATA, handler))] ?? '?'} /${base}/${String(Reflect.getMetadata(PATH_METADATA, handler))}`,
      status: Reflect.getMetadata(HTTP_CODE_METADATA, handler) as number | undefined,
      access: Reflect.getMetadata(ACCESS_METADATA, handler),
    }));
}

const ROUTES = routesOf(EligibilityController);
const MATRIX = 'GET /v1/branches/:id/eligibilities';
const SET = 'POST /v1/branches/:id/eligibilities/set';
const ROWS = 'GET /v1/employees/:id/eligibilities';
const declarationOf = (route: string): CanDeclaration | CanViewDeclaration => {
  const found = ROUTES.find((entry) => entry.route === route);
  if (found === undefined) throw new Error(`no route ${route}`);
  return found.access as CanDeclaration | CanViewDeclaration;
};

describe('add-service-eligibility · the three eligibility routes (design D2)', () => {
  it('declares P2.ELG.01 – 03 with one access declaration each', () => {
    expect(Object.fromEntries(ROUTES.map((entry) => [entry.route, entry.access]))).toStrictEqual({
      [MATRIX]: { kind: 'canView', module: 'eligibility', branch: 'params.id' },
      [SET]: { kind: 'can', code: 'eligibility.update', branch: 'params.id' },
      [ROWS]: {
        kind: 'canView',
        module: 'eligibility',
        target: 'employee:id',
        orSelf: 'employee.id',
      },
    });
  });

  it('answers 200 for the set, a POST that creates nothing', () => {
    expect(ROUTES.find((entry) => entry.route === SET)?.status).toBe(200);
  });

  it('every branch path is one the access guard reads', () => {
    for (const { access } of ROUTES) {
      const branch = (access as { branch?: string }).branch;
      if (branch !== undefined) expect(() => parseBranchPath(branch)).not.toThrow();
    }
  });
});

const { B1, B3 } = FIXTURE_IDS.branches;
const TODAY = '2026-10-05';
const grant = (code: string, branchIds: string[] | 'company'): AssignmentRow => ({
  code,
  module: 'eligibility',
  scope_type: branchIds === 'company' ? ScopeType.COMPANY : ScopeType.BRANCHES,
  revoked_at: null,
  permission_archived_at: null,
  role_archived_at: null,
  role_status: RoleStatus.ACTIVE,
  branch_ids: branchIds === 'company' ? [] : branchIds,
});
const grantsOf = (assignments: AssignmentRow[]) =>
  GrantSet.build({ assignments, branches: [] }, TODAY);

// The fixture people (spec-fixtures §2): U Kyaw Zin (Admin · company), Ma Hnin (Manager · B3), Ko Zaw
// (Manager · B1), Ko Aung (Barber · no eligibility code), a view-only holder.
const kyawZin = grantsOf([
  grant('eligibility.view', 'company'),
  grant('eligibility.update', 'company'),
]);
const hnin = grantsOf([grant('eligibility.view', [B3]), grant('eligibility.update', [B3])]);
const zaw = grantsOf([grant('eligibility.view', [B1]), grant('eligibility.update', [B1])]);
const viewOnly = grantsOf([grant('eligibility.view', [B3])]);
const updateOnly = grantsOf([grant('eligibility.update', [B3])]);
const aung = grantsOf([]);
const at = (branchId: string): Target => ({
  kind: 'branches',
  branchIds: [branchId],
  match: 'all',
});
const method = (route: string) => route.split(' ')[0] ?? '';
const decision = (grants: GrantSet, route: string, target: Target) =>
  decide(declarationOf(route), grants, target, method(route));

describe('add-service-eligibility · who may write which branch (owner EL2 · API-PERM-07)', () => {
  it('Scenario: Admin at another branch — U Kyaw Zin sets at B1 and at B3', () => {
    expect(decision(kyawZin, SET, at(B1))).toStrictEqual({ allow: true });
    expect(decision(kyawZin, SET, at(B3))).toStrictEqual({ allow: true });
  });

  it('Scenario: A manager of B1 at B3, and a manager of B3 at B1 — 403 forbidden', () => {
    const refused = {
      allow: false,
      status: 403,
      code: ErrorCode.FORBIDDEN,
      required: 'eligibility.update',
    };
    expect(decision(zaw, SET, at(B3))).toStrictEqual(refused);
    expect(decision(hnin, SET, at(B1))).toStrictEqual(refused);
    expect(decision(hnin, SET, at(B3))).toStrictEqual({ allow: true });
  });

  it('Scenario: A barber without the code — 403 with context.required = eligibility.update', () => {
    expect(decision(aung, SET, at(B3))).toStrictEqual({
      allow: false,
      status: 403,
      code: ErrorCode.FORBIDDEN,
      required: 'eligibility.update',
    });
  });

  it('the view code alone does not write', () => {
    expect(decision(viewOnly, SET, at(B3))).toMatchObject({ allow: false, status: 403 });
  });
});

describe('add-service-eligibility · who may read the matrix (API-PERM-03 · API-PERM-06)', () => {
  it('Scenario: Who may read the matrix — U Kyaw Zin 200, Ko Zaw 404 at B3, Ko Aung 403', () => {
    expect(decision(kyawZin, MATRIX, at(B1))).toStrictEqual({ allow: true });
    expect(decision(zaw, MATRIX, at(B3))).toStrictEqual({
      allow: false,
      status: 404,
      code: ErrorCode.NOT_FOUND,
    });
    expect(decision(aung, MATRIX, at(B3))).toStrictEqual({
      allow: false,
      status: 403,
      code: ErrorCode.FORBIDDEN,
      required: 'eligibility.view',
    });
  });

  it('Scenario: The update code alone opens the matrix (view⁺)', () => {
    expect(decision(updateOnly, MATRIX, at(B3))).toStrictEqual({ allow: true });
    expect(decision(viewOnly, MATRIX, at(B3))).toStrictEqual({ allow: true });
  });
});

describe("add-service-eligibility · who may read an employee's rows (API-PERM-04 · P1-RULE-11)", () => {
  const employee = (branchIds: string[]): Target => ({
    kind: 'branches',
    branchIds,
    match: 'any',
    self: false,
  });
  const own: Target = { kind: 'branches', branchIds: [B3], match: 'any', self: true };

  it('Scenario: A barber reads his own rows without a code', () => {
    expect(decision(aung, ROWS, own)).toStrictEqual({ allow: true });
  });

  it('Scenario: Outside the scope and without the code — Ko Zaw 404, a barber of B3 403', () => {
    expect(decision(zaw, ROWS, employee([B3]))).toStrictEqual({
      allow: false,
      status: 404,
      code: ErrorCode.NOT_FOUND,
    });
    expect(decision(aung, ROWS, employee([B3]))).toStrictEqual({
      allow: false,
      status: 403,
      code: ErrorCode.FORBIDDEN,
      required: 'eligibility.view',
    });
  });

  it('a holder passes when the grant overlaps one of the employee’s branches (U Kyaw Zin at B1 and B3)', () => {
    expect(decision(hnin, ROWS, employee([B1, B3]))).toStrictEqual({ allow: true });
  });
});
