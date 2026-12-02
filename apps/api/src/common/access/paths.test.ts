import { describe, expect, it } from 'vitest';

import {
  branchIdsAt,
  isBlank,
  parseBranchPath,
  parseEmployeeTarget,
  parseOrSelf,
} from './paths.js';

// add-employee-management task 2.2 — the list-of-ids path `body.branch_ids[]` of `POST /v1/employees`
// (design D2), beside the list-of-objects path the guard already reads.

const at = (body: unknown) => {
  const path = parseBranchPath('body.branch_ids[]');
  if (path.kind === 'entity') throw new Error('not a list path');
  return branchIdsAt(path, { body, query: {}, params: {} });
};

describe('the access path body.branch_ids[]', () => {
  it('parses as a list whose elements are the ids', () => {
    expect(parseBranchPath('body.branch_ids[]')).toEqual({
      kind: 'list',
      source: 'body',
      list: 'branch_ids',
      field: '',
      optional: false,
    });
    expect(parseBranchPath('body.items[].branch_id')).toMatchObject({
      list: 'items',
      field: 'branch_id',
    });
  });

  it('names every id of the list', () => {
    expect(at({ branch_ids: ['a', 'b'] })).toEqual({ empty: false, ids: ['a', 'b'] });
  });

  it('an empty list names no branch, which only company scope covers', () => {
    expect(at({ branch_ids: [] })).toEqual({ empty: false, ids: [] });
  });

  it.each([{}, { branch_ids: 'a' }, { branch_ids: ['a', 3] }, { branch_ids: ['a', ''] }, null])(
    'a missing, malformed or incomplete list (%j) covers nothing',
    (body) => {
      expect(at(body)).toEqual({ empty: false, ids: [] });
    },
  );
});

// add-leave-requests task 2.1 — design D4: the optional employee target and the optional orSelf path.
describe('add-leave-requests · the optional employee member (design D4)', () => {
  it('parseEmployeeTarget reads the name and the trailing `?`', () => {
    expect(parseEmployeeTarget('employee:id')).toStrictEqual({ name: 'id', optional: false });
    expect(parseEmployeeTarget('employee:body.employee_id')).toStrictEqual({
      name: 'body.employee_id',
      optional: false,
    });
    expect(parseEmployeeTarget('employee:body.employee_id?')).toStrictEqual({
      name: 'body.employee_id',
      optional: true,
    });
  });

  it('parseOrSelf reads the path and the trailing `?`', () => {
    expect(parseOrSelf('body.employee_id?')).toStrictEqual({
      path: 'body.employee_id',
      optional: true,
    });
    expect(parseOrSelf('entity.employee_id')).toStrictEqual({
      path: 'entity.employee_id',
      optional: false,
    });
  });

  it('isBlank: absent, null and the empty text are blank; an id and 0 are not', () => {
    expect([undefined, null, ''].map(isBlank)).toStrictEqual([true, true, true]);
    expect(['x', 0, false].map(isBlank)).toStrictEqual([false, false, false]);
  });
});
