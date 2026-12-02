import { describe, expect, it } from 'vitest';

import { branchIdsAt, entityIdAt, parseBranchPath } from './paths.js';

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

// add-refunds task 3.13 — `body.sale_id→entity.branch_id` (design D2): the entity's id is read from the
// body; a missing or non-string one is no id, so the loader finds nothing and the guard answers 404.
describe('the access path body.sale_id→entity.branch_id', () => {
  const path = parseBranchPath('body.sale_id→entity.branch_id');
  if (path.kind !== 'entity') throw new Error('not an entity path');
  const idIn = (body: unknown) => entityIdAt(path, { body, query: {}, params: {} });

  it('parses as an entity path read from the body', () => {
    expect(path).toEqual({
      kind: 'entity',
      source: 'body',
      param: 'sale_id',
      field: 'branch_id',
      optional: false,
    });
    expect(parseBranchPath('params.id→entity.branch_id')).toMatchObject({
      source: 'params',
      param: 'id',
    });
  });

  it('reads the id from the body', () => {
    expect(idIn({ sale_id: 'abc' })).toBe('abc');
  });

  it.each([{}, { sale_id: 5 }, { sale_id: null }, null, 'text'])(
    'a missing or non-string sale_id (%j) names no id',
    (body) => {
      expect(idIn(body)).toBeUndefined();
    },
  );

  it('a route parameter path still reads the parameter', () => {
    const byParam = parseBranchPath('params.id→entity.branch_id');
    if (byParam.kind !== 'entity') throw new Error('not an entity path');
    expect(entityIdAt(byParam, { body: { id: 'x' }, query: {}, params: { id: 'p' } })).toBe('p');
  });
});

// add-service-prices task 3.1 — the two-member path of the copy, `body.from_branch_id|body.to_branch_id`
// (design D2): both ids are named, and a write needs every one covered.
describe('the access path body.from_branch_id|body.to_branch_id', () => {
  const both = (body: unknown) => {
    const path = parseBranchPath('body.from_branch_id|body.to_branch_id');
    if (path.kind === 'entity') throw new Error('not a field path');
    return branchIdsAt(path, { body, query: {}, params: {} });
  };

  it('parses as two members of the body', () => {
    expect(parseBranchPath('body.from_branch_id|body.to_branch_id')).toEqual({
      kind: 'fields',
      members: [
        { source: 'body', field: 'from_branch_id' },
        { source: 'body', field: 'to_branch_id' },
      ],
      optional: false,
    });
  });

  it('names both ids, in the order of the path', () => {
    expect(both({ from_branch_id: 'a', to_branch_id: 'b' })).toEqual({
      empty: false,
      ids: ['a', 'b'],
    });
  });

  it.each([
    {},
    { from_branch_id: 'a' },
    { from_branch_id: 'a', to_branch_id: 3 },
    { from_branch_id: '', to_branch_id: 'b' },
    null,
  ])('a missing, malformed or blank member (%j) covers nothing', (body) => {
    expect(both(body)).toEqual({ empty: false, ids: [] });
  });

  it('still rejects a malformed path', () => {
    expect(() => parseBranchPath('body.a|')).toThrow('malformed access path');
    expect(() => parseBranchPath('body.a|nope.b')).toThrow('malformed access path');
  });
});
