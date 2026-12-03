'use client';

import { useTranslations } from 'next-intl';
import { useId } from 'react';

import { errorMessageKey } from '@point/shared';

import { Checkbox } from '../../primitives/checkbox';
import type { ChoiceOption } from '../ChoiceGroup/ChoiceGroup';
import { DataText } from '../DataText/DataText';
import { FieldMessage } from '../FormField/FieldMessage';
import type { FieldError } from '../FormField/FormField';

// Several choices among a few options (AD-FORM-14 · AD-A11Y-04 · AD-A11Y-05 · AD-VIS-07 · D-UI-01 · design
// D10 — the check boxes of the employee form's branches, add-employee-management task 9.5): every option is a
// 44 px row, 8 px from the next, with a check box and its text; the group is named by a visible label in the
// FormField label style, or by `aria-label` where a visible title already names it. `required` adds the
// asterisk; `error` puts the message of `error.<code>` under the options and links it with
// `aria-describedby`. The options are `ChoiceOption`s of the ChoiceGroup, so a screen builds both alike; an
// option's `testId` lands on its check box. Option text goes through DataText.

const REQUIRED_MARK = '*';

interface CheckboxGroupBase {
  readonly options: readonly ChoiceOption[];
  /** The values ticked now, in any order. */
  readonly values: readonly string[];
  /** Told the new ticked values, in the order of `options`. */
  readonly onChange: (values: readonly string[]) => void;
  readonly required?: boolean;
  readonly error?: FieldError;
  /** Set on the group's wrapper. */
  readonly 'data-testid'?: string;
}

/** Exactly one name: a visible `label`, or an `aria-label` when a visible title already names the group. */
export type CheckboxGroupProps = CheckboxGroupBase &
  (
    | { readonly label: string; readonly 'aria-label'?: never }
    | { readonly 'aria-label': string; readonly label?: never }
  );

export function CheckboxGroup(props: CheckboxGroupProps) {
  const { options, values, onChange, required = false, error, 'data-testid': testId } = props;
  const t = useTranslations();
  const id = useId();
  const labelId = `${id}-label`;
  const errorId = `${id}-error`;
  const toggle = (value: string, checked: boolean) =>
    onChange(
      options
        .map((option) => option.value)
        .filter((candidate) => (candidate === value ? checked : values.includes(candidate))),
    );
  return (
    <div className="flex flex-col gap-1.5" data-slot="checkbox-group" data-testid={testId}>
      {props.label === undefined ? null : (
        <span id={labelId} className="text-sm font-semibold">
          <span>{props.label}</span>
          {required ? (
            <span data-slot="required-mark" aria-hidden className="ms-1 text-destructive">
              {REQUIRED_MARK}
            </span>
          ) : null}
        </span>
      )}
      <div
        role="group"
        {...(props.label === undefined
          ? { 'aria-label': props['aria-label'] }
          : { 'aria-labelledby': labelId })}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        aria-required={required || undefined}
        className="flex flex-col gap-2"
      >
        {options.map((option) => {
          const optionId = `${id}-${option.value}`;
          return (
            <label
              key={option.value}
              htmlFor={optionId}
              className="flex min-h-11 items-center gap-3 rounded-md px-1 hover:bg-muted has-disabled:opacity-50"
            >
              <Checkbox
                id={optionId}
                checked={values.includes(option.value)}
                disabled={option.disabled}
                onCheckedChange={(next) => toggle(option.value, next === true)}
                aria-invalid={error ? true : undefined}
                data-testid={option.testId}
              />
              <DataText>{option.label}</DataText>
            </label>
          );
        })}
      </div>
      {error ? (
        <FieldMessage id={errorId}>
          {error.message ?? t(errorMessageKey(error.code), error.params)}
        </FieldMessage>
      ) : null}
    </div>
  );
}
