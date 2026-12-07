import { z } from 'zod';

import {
  CATALOGUE_CODE_PREFIX,
  type EmployeeCreateBody,
  employeeCreateSchema,
} from '@point/shared';

// add-employee-management — the new-employee form's values and the body they become (P1.EMP.02 · AD-FORM-03 /
// 04 · design D4 · D12). Every value is the text of its input (a switch and a list of ticked branches aside);
// the body is checked by the API's own schema (`employeeCreateSchema`), so the form shows the messages the API
// would send on the same member paths. An empty code is not sent (the API gives the next number — owner EM1),
// nor is any other blank optional member; `send_invite` is always sent (the switch is on by default).

export interface EmployeeFormValues {
  email: string;
  employee_code: string;
  name_mm: string;
  name_en: string;
  phone: string;
  /** A business date `YYYY-MM-DD`, or empty. */
  join_date: string;
  internal_notes: string;
  send_invite: boolean;
  /** The ids of the ticked branches. */
  branch_ids: string[];
}

/** The optional text members: a blank one is left out of the body. */
const OPTIONAL_MEMBERS = [
  'employee_code',
  'name_en',
  'phone',
  'join_date',
  'internal_notes',
] as const;

/** A new employee: every input empty, the invite on, and the branches given (a manager's own one ticked). */
export function emptyEmployeeValues(branchIds: readonly string[] = []): EmployeeFormValues {
  return {
    email: '',
    employee_code: '',
    name_mm: '',
    name_en: '',
    phone: '',
    join_date: '',
    internal_notes: '',
    send_invite: true,
    branch_ids: [...branchIds],
  };
}

const blank = (text: string) => text.trim() === '';

/** P1.EMP.02: the filled members; the e-mail and the Myanmar name are sent as typed, for the schema to judge. */
export function createBody(values: EmployeeFormValues): Record<string, unknown> {
  const body: Record<string, unknown> = {
    email: values.email,
    name_mm: values.name_mm,
    send_invite: values.send_invite,
    branch_ids: values.branch_ids,
  };
  for (const key of OPTIONAL_MEMBERS) if (!blank(values[key])) body[key] = values[key];
  return body;
}

const REQUIRED = `${CATALOGUE_CODE_PREFIX}required`;

/**
 * The create form's schema: what the form itself knows — an empty e-mail or Myanmar name is `error.required`
 * (the schema would say `email_invalid`), and a caller who holds `employee.create` at branch scope must tick
 * a branch (`requireBranch`; a company-scope holder may tick none) — then the inputs → the body →
 * `employeeCreateSchema`.
 */
export function createFormSchema(
  requireBranch: boolean,
): z.ZodType<EmployeeCreateBody, EmployeeFormValues> {
  return z
    .custom<EmployeeFormValues>()
    .superRefine((values, ctx) => {
      if (blank(values.email)) ctx.addIssue({ code: 'custom', path: ['email'], message: REQUIRED });
      if (blank(values.name_mm)) {
        ctx.addIssue({ code: 'custom', path: ['name_mm'], message: REQUIRED });
      }
      if (requireBranch && values.branch_ids.length === 0) {
        ctx.addIssue({ code: 'custom', path: ['branch_ids'], message: REQUIRED });
      }
    })
    .transform((values): unknown => createBody(values))
    .pipe(employeeCreateSchema);
}
