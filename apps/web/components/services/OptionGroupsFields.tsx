'use client';

import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { OptionLimits } from '@point/shared';
import { BilingualInput, Button, type FieldError, FormField } from '@point/ui';

import {
  type GroupDraft,
  type ValueDraft,
  emptyGroup,
  emptyValue,
  mayAddGroup,
  move,
} from '../../lib/services/options-form';

// The groups and values of a service as inputs (add-option-services design D9 · AD-SVC-02 · AD-CMP-13 · AD-FORM-09):
// the groups in order, each with its values in order — every name a Myanmar (required) + English (optional) pair —
// with move up / down, remove, add value and add group (disabled at two). Used by the Options tab and by the
// create form when Options is the pricing mode. `errorAt` answers the error of a path relative to the body
// (`groups`, `groups.0.name_mm`, `groups.0.values`, `groups.0.values.1.name_mm`).

export interface OptionGroupsFieldsProps {
  readonly groups: readonly GroupDraft[];
  readonly onChange: (groups: readonly GroupDraft[]) => void;
  readonly errorAt: (path: string) => FieldError | undefined;
}

export function OptionGroupsFields({ groups, onChange, errorAt }: OptionGroupsFieldsProps) {
  const t = useTranslations('services.options');
  const setGroup = (index: number, next: GroupDraft) =>
    onChange(groups.map((group, at) => (at === index ? next : group)));
  const setValue = (gi: number, vi: number, next: ValueDraft) => {
    const group = groups[gi];
    if (group !== undefined) {
      setGroup(gi, { ...group, values: group.values.map((v, at) => (at === vi ? next : v)) });
    }
  };
  const groupsError = errorAt('groups');
  return (
    <>
      <ol className="grid gap-6">
        {groups.map((group, gi) => (
          <li
            key={group.key}
            className="grid gap-4 rounded-md border border-border p-4"
            data-testid={`options-group-${gi}`}
          >
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <FormField
                  label={t('groupName', { n: gi + 1 })}
                  error={errorAt(`groups.${gi}.name_mm`)}
                >
                  {(control) => (
                    <BilingualInput
                      {...control}
                      maxLength={OptionLimits.NAME_MAX}
                      value={{ mm: group.name_mm, en: group.name_en === '' ? null : group.name_en }}
                      onChange={(next) =>
                        setGroup(gi, { ...group, name_mm: next.mm, name_en: next.en ?? '' })
                      }
                      testIds={{ mm: `options-group-mm-${gi}`, en: `options-group-en-${gi}` }}
                    />
                  )}
                </FormField>
              </div>
              <Rowtools
                label={t('group', { n: gi + 1 })}
                first={gi === 0}
                last={gi === groups.length - 1}
                onUp={() => onChange(move(groups, gi, -1))}
                onDown={() => onChange(move(groups, gi, 1))}
                onRemove={() => onChange(groups.filter((_, at) => at !== gi))}
                removable={groups.length > 1}
                testId={`options-group-${gi}`}
              />
            </div>
            <ul className="grid gap-3" aria-label={t('values')}>
              {group.values.map((value, vi) => (
                <li
                  key={value.key}
                  className="flex items-start gap-2"
                  data-testid={`options-value-${gi}-${vi}`}
                >
                  <div className="min-w-0 flex-1">
                    <FormField
                      label={t('valueName', { n: vi + 1 })}
                      error={errorAt(`groups.${gi}.values.${vi}.name_mm`)}
                    >
                      {(control) => (
                        <BilingualInput
                          {...control}
                          maxLength={OptionLimits.NAME_MAX}
                          value={{
                            mm: value.name_mm,
                            en: value.name_en === '' ? null : value.name_en,
                          }}
                          onChange={(next) =>
                            setValue(gi, vi, { ...value, name_mm: next.mm, name_en: next.en ?? '' })
                          }
                          testIds={{
                            mm: `options-value-mm-${gi}-${vi}`,
                            en: `options-value-en-${gi}-${vi}`,
                          }}
                        />
                      )}
                    </FormField>
                  </div>
                  <Rowtools
                    label={t('value', { n: vi + 1 })}
                    first={vi === 0}
                    last={vi === group.values.length - 1}
                    onUp={() => setGroup(gi, { ...group, values: move(group.values, vi, -1) })}
                    onDown={() => setGroup(gi, { ...group, values: move(group.values, vi, 1) })}
                    onRemove={() =>
                      setGroup(gi, { ...group, values: group.values.filter((_, at) => at !== vi) })
                    }
                    removable={group.values.length > 1}
                    testId={`options-value-${gi}-${vi}`}
                  />
                </li>
              ))}
            </ul>
            {errorAt(`groups.${gi}.values`) === undefined ? null : (
              <p role="alert" className="text-sm text-destructive">
                {t('valuesRequired')}
              </p>
            )}
            <div>
              <Button
                icon={<Plus />}
                onClick={() => setGroup(gi, { ...group, values: [...group.values, emptyValue()] })}
                disabled={group.values.length >= OptionLimits.VALUES_MAX}
                data-testid={`options-add-value-${gi}`}
              >
                {t('addValue')}
              </Button>
            </div>
          </li>
        ))}
      </ol>
      <div className="grid gap-2">
        <div>
          <Button
            icon={<Plus />}
            onClick={() => onChange([...groups, emptyGroup()])}
            disabled={!mayAddGroup(groups)}
            data-testid="options-add-group"
          >
            {t('addGroup')}
          </Button>
        </div>
        {mayAddGroup(groups) ? null : (
          <p className="text-sm text-muted-foreground" data-testid="options-group-limit">
            {t('groupLimit')}
          </p>
        )}
        {groupsError === undefined ? null : (
          <p role="alert" className="text-sm text-destructive" data-testid="options-groups-error">
            {t('groupsRequired')}
          </p>
        )}
      </div>
    </>
  );
}

/** Move up / down and remove of one row — icon buttons named after the row (AD-A11Y). */
function Rowtools({
  label,
  first,
  last,
  onUp,
  onDown,
  onRemove,
  removable,
  testId,
}: Readonly<{
  label: string;
  first: boolean;
  last: boolean;
  onUp: () => void;
  onDown: () => void;
  onRemove: () => void;
  removable: boolean;
  testId: string;
}>) {
  const t = useTranslations('services.options');
  return (
    <div className="flex gap-1 pt-7">
      <Button
        variant="ghost"
        iconOnly
        icon={<ArrowUp />}
        disabled={first}
        aria-label={t('moveUp', { name: label })}
        data-testid={`${testId}-up`}
        onClick={onUp}
      />
      <Button
        variant="ghost"
        iconOnly
        icon={<ArrowDown />}
        disabled={last}
        aria-label={t('moveDown', { name: label })}
        data-testid={`${testId}-down`}
        onClick={onDown}
      />
      <Button
        variant="ghost"
        iconOnly
        icon={<X />}
        disabled={!removable}
        aria-label={t('remove', { name: label })}
        data-testid={`${testId}-remove`}
        onClick={onRemove}
      />
    </div>
  );
}
