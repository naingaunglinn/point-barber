'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { CATALOGUE_CODE_PREFIX, type Problem, type OptionsSetBody } from '@point/shared';
import { Button, type FieldError, FormAlert, toast, useUnsavedChanges } from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import {
  type GroupDraft,
  type OptionsIssue,
  bodyOf,
  isDirty,
  issuesOf,
} from '../../lib/services/options-form';
import type { OptionsSaved } from '../../lib/services/options-queries';
import { OptionGroupsFields } from './OptionGroupsFields';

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
      <OptionGroupsFields groups={groups} onChange={change} errorAt={errorAt} />
      <div className="sticky bottom-[calc(--spacing(14)+1px+env(safe-area-inset-bottom))] z-10 flex items-center gap-2 border-t border-border bg-background py-3 md:bottom-0 md:justify-end">
        <Button type="submit" variant="primary" loading={saving} data-testid="service-save">
          {tAction('save')}
        </Button>
      </div>
    </form>
  );
}
