import { z } from 'zod';

import {
  type EmployeeDto,
  type EmployeeUpdateBody,
  EmployeeLimits,
  employeeUpdateSchema,
} from '@point/shared';

// add-employee-management — the Profile tab's values and the body they become (P1.EMP.04 · AD-FORM-03 / 08 ·
// design D4 · D12). Every value is the text of its input (the website switch aside); the body is checked by
// the API's own schema (`employeeUpdateSchema`), so the form shows the messages the API would send. A save
// sends only the members whose input changed — a cleared optional input is `null` — and the stored
// `updated_at` as `expected_updated_at` (API-IDEM-04); members of a group the caller may not change are text, so
// they never differ and are never sent (P1.EMP.04 groups).

export interface ProfileValues {
  employee_code: string;
  name_mm: string;
  name_en: string;
  phone: string;
  join_date: string;
  internal_notes: string;
  public_profile: boolean;
  public_specialty_mm: string;
  public_specialty_en: string;
  /** `''` = not shown, else `1.0` … `5.0` in steps of 0.5. */
  public_rating: string;
}

/** The choices of the rating select: *Not shown* is `''`, then 1.0, 1.5 … 5.0 (OPEN-37 · P1.EMP.12). */
export const RATING_VALUES: readonly string[] = [
  '',
  ...Array.from(
    {
      length:
        (EmployeeLimits.RATING_MAX - EmployeeLimits.RATING_MIN) / EmployeeLimits.RATING_STEP + 1,
    },
    (_, index) => (EmployeeLimits.RATING_MIN + index * EmployeeLimits.RATING_STEP).toFixed(1),
  ),
];

const textOf = (value: string | null | undefined): string => value ?? '';

/** The inputs of a stored employee. */
export function profileValues(employee: EmployeeDto): ProfileValues {
  return {
    employee_code: employee.employee_code,
    name_mm: employee.name_mm,
    name_en: textOf(employee.name_en),
    phone: textOf(employee.phone),
    join_date: textOf(employee.join_date),
    internal_notes: textOf(employee.internal_notes),
    public_profile: employee.public_profile,
    public_specialty_mm: textOf(employee.public_specialty_mm),
    public_specialty_en: textOf(employee.public_specialty_en),
    public_rating: employee.public_rating === null ? '' : employee.public_rating.toFixed(1),
  };
}

const blank = (text: string) => text.trim() === '';
/** The optional text members: a cleared input is `null`. */
const NULLABLE = [
  'name_en',
  'phone',
  'join_date',
  'internal_notes',
  'public_specialty_mm',
  'public_specialty_en',
] as const;

/** P1.EMP.04: the changed members and `expected_updated_at`. */
export function updateBody(
  values: ProfileValues,
  stored: ProfileValues,
  expectedUpdatedAt: string,
): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (values.employee_code !== stored.employee_code) body.employee_code = values.employee_code;
  if (values.name_mm !== stored.name_mm) body.name_mm = values.name_mm;
  for (const key of NULLABLE) {
    if (values[key] !== stored[key]) body[key] = blank(values[key]) ? null : values[key];
  }
  if (values.public_profile !== stored.public_profile) body.public_profile = values.public_profile;
  if (values.public_rating !== stored.public_rating) {
    body.public_rating = values.public_rating === '' ? null : Number(values.public_rating);
  }
  body.expected_updated_at = expectedUpdatedAt;
  return body;
}

/** The form's schema for one stored employee: the changed members → `employeeUpdateSchema`. */
export function updateFormSchema(
  stored: ProfileValues,
  expectedUpdatedAt: string,
): z.ZodType<EmployeeUpdateBody, ProfileValues> {
  return z
    .custom<ProfileValues>()
    .transform((values): unknown => updateBody(values, stored, expectedUpdatedAt))
    .pipe(employeeUpdateSchema);
}
