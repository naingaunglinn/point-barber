import { describe, expect, it } from 'vitest';

import { SUMMARIES } from '../../test/branch-fixtures';
import { createBody, createFormSchema, emptyEmployeeValues } from './form-values';

// add-employee-management task 9.5 — the new-employee form's values become the body of P1.EMP.02 and are checked
// by the API's schema (design D4): blanks are left out, the code is sent only when typed, an empty e-mail or
// Myanmar name is `required`, and a branch-scope caller must tick a branch.
const B3 = SUMMARIES.B3.id;
const filled = () => ({
  ...emptyEmployeeValues([B3]),
  email: 'lin@point.test',
  name_mm: 'ကိုလင်း',
  name_en: 'Ko Lin',
});

const issuesOf = (schema: ReturnType<typeof createFormSchema>, values: unknown) => {
  const result = schema.safeParse(values);
  return result.success
    ? []
    : result.error.issues.map((issue) => [issue.path.join('.'), issue.message, issue.code]);
};

describe('the new-employee form values', () => {
  it('Scenario: Ko Lin — the body has the e-mail, the names, the invite and B3, and no code, phone, date or notes', () => {
    expect(createBody(filled())).toStrictEqual({
      email: 'lin@point.test',
      name_mm: 'ကိုလင်း',
      name_en: 'Ko Lin',
      send_invite: true,
      branch_ids: [B3],
    });
  });

  it('a typed code, phone, join date and notes are sent; a blank (spaces only) one is not', () => {
    const body = createBody({
      ...filled(),
      employee_code: 'PT0001',
      phone: '09 400 000 112',
      join_date: '2026-10-05',
      internal_notes: '   ',
    });
    expect(body).toMatchObject({
      employee_code: 'PT0001',
      phone: '09 400 000 112',
      join_date: '2026-10-05',
    });
    expect(body).not.toHaveProperty('internal_notes');
  });

  it('the schema parses the body: the invite off stays false, a company holder may tick no branch', () => {
    const parsed = createFormSchema(false).parse({
      ...filled(),
      send_invite: false,
      branch_ids: [],
    });
    expect(parsed).toStrictEqual({
      email: 'lin@point.test',
      name_mm: 'ကိုလင်း',
      name_en: 'Ko Lin',
      send_invite: false,
      branch_ids: [],
    });
  });

  it('Scenario: Required fields — an empty form says required under the e-mail and the Myanmar name', () => {
    expect(issuesOf(createFormSchema(false), emptyEmployeeValues())).toStrictEqual([
      ['email', 'code:required', 'custom'],
      ['name_mm', 'code:required', 'custom'],
    ]);
  });

  it("Scenario: A manager's branches — unticking the only branch is `required` under branch_ids, a company holder is not asked", () => {
    const none = { ...filled(), branch_ids: [] };
    expect(issuesOf(createFormSchema(true), none)).toStrictEqual([
      ['branch_ids', 'code:required', 'custom'],
    ]);
    expect(issuesOf(createFormSchema(false), none)).toStrictEqual([]);
  });

  it("the API's own limits apply: a code over 100 characters, an e-mail that is not one", () => {
    const schema = createFormSchema(false);
    expect(issuesOf(schema, { ...filled(), employee_code: 'x'.repeat(101) })[0]).toStrictEqual([
      'employee_code',
      expect.any(String),
      'too_big',
    ]);
    expect(issuesOf(schema, { ...filled(), email: 'not-an-email' })[0]?.[0]).toBe('email');
  });
});
