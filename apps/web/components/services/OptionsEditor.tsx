'use client';

import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import {
  CATALOGUE_CODE_PREFIX,
  type Problem,
  OptionLimits,
  type OptionsSetBody,
} from '@point/shared';
import {
  BilingualInput,
  Button,
  type FieldError,
  FormAlert,
  FormField,
  toast,
  useUnsavedChanges,
} from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import {
  type GroupDraft,
  type OptionsIssue,
  type ValueDraft,
  bodyOf,
  emptyGroup,
  emptyValue,
  isDirty,
  issuesOf,
  mayAddGroup,
  move,
} from '../../lib/services/options-form';
import type { OptionsSaved, OptionsWarning } from '../../lib/services/options-queries';

// The Options tab of the service page (add-option-services spec "The Options tab of the service form edits the
// groups and values" · AD-SVC-02 · AD-CMP-13 · AD-FORM-09 · AD-FORM-12 · design D9): the groups in order, each
// with its values in order — every name a Myanmar (required) + English (optional) pair — with move up / down,
// remove, add value and add group (disabled at two). Save sends the whole `OptionsSet`; what the shared schema
// refuses is shown under its field at once, what the API refuses under the field it names (`errors[].field`) or in
// the inline alert above the form (`has_variant_prices`, `already_exists`, …). The `warnings[]` of a save are
// listed under the form by the tab (they outlive the form's restart).

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };

export interface OptionsEditorProps {
  readonly stored: readonly GroupDraft[];
  readonly save: (body: OptionsSetBody) => Promise<OptionsSaved>;
  /** The save went through: the tab reads the service again and shows the warnings. */
  readonly onSaved: (saved: OptionsSaved) => void;
  readonly onDirtyChange: (dirty: boolean) => void;
}

/** The field errors the server named: `errors[].field` as `groups.0.values.1.name_mm`. */
function issuesOfProblem(problem: Problem): OptionsIssue[] {
  return (problem.errors ?? [])
    .filter((item) => item.field.startsWith('groups'))
    .map((item) => ({ path: item.field, code: item.code.replace(CATALOGUE_CODE_PREFIX, '') }));
}

export function OptionsEditor({ stored, save, onSaved, onDirtyChange }: OptionsEditorProps) {
  const t = useTranslations('services.options');
  const tAction = useTranslations('common.action');
  const [groups, setGroups] = useState<readonly GroupDraft[]>(stored);
  const [issues, setIssues] = useState<readonly OptionsIssue[]>([]);
  const [alert, setAlert] = useState<Refusal | null>(null);
  const [saving, setSaving] = useState(false);
  const dirty = isDirty(groups, stored);
  useUnsavedChanges(dirty);
  const change = (next: readonly GroupDraft[]) => {
    setGroups(next);
    setIssues([]);
    onDirtyChange(isDirty(next, stored));
  };
  const errorAt = (path: string): FieldError | undefined => {
    const found = issues.find((issue) => issue.path === path);
    return found === undefined ? undefined : { code: found.code };
  };
  const setGroup = (index: number, next: GroupDraft) =>
    change(groups.map((group, at) => (at === index ? next : group)));
  const setValue = (gi: number, vi: number, next: ValueDraft) => {
    const group = groups[gi];
    if (group !== undefined) {
      setGroup(gi, { ...group, values: group.values.map((v, at) => (at === vi ? next : v)) });
    }
  };

  const submit = async () => {
    setAlert(null);
    const found = issuesOf(groups);
    if (found.length > 0) {
      setIssues(found);
      return;
    }
    setSaving(true);
    try {
      const saved = await save(bodyOf(groups) as OptionsSetBody);
      toast.success(t('saved'));
      onSaved(saved);
    } catch (error) {
      if (!(error instanceof ApiProblem)) {
        setAlert(NO_ANSWER);
      } else {
        const named = issuesOfProblem(error.problem);
        setIssues(named);
        // A refusal tied to a field shows there; the rest is the alert above the form.
        setAlert(named.length > 0 ? null : error.problem);
      }
    } finally {
      setSaving(false);
    }
  };

  const groupsError = errorAt('groups');
  return (
    <form
      noValidate
      className="grid gap-8"
      data-testid="service-options-form"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {alert === null ? null : (
        <div data-testid="service-alert">
          <FormAlert problem={alert} />
        </div>
      )}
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
                onUp={() => change(move(groups, gi, -1))}
                onDown={() => change(move(groups, gi, 1))}
                onRemove={() => change(groups.filter((_, at) => at !== gi))}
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
            onClick={() => change([...groups, emptyGroup()])}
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
      <div className="sticky bottom-[calc(--spacing(14)+1px+env(safe-area-inset-bottom))] z-10 flex items-center gap-2 border-t border-border bg-background py-3 md:bottom-0 md:justify-end">
        <Button type="submit" variant="primary" loading={saving} data-testid="service-save">
          {tAction('save')}
        </Button>
      </div>
    </form>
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

export type { OptionsWarning };
