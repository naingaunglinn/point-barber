'use client';

import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';

import {
  type Branch,
  BranchLimits,
  ErrorCode,
  type Problem,
  type WebsiteOverview,
} from '@point/shared';
import {
  Button,
  ChoiceGroup,
  ErrorState,
  FormAlert,
  ReadOnlyFields,
  Skeleton,
  applyProblem,
  useAppForm,
  useTextField,
  useUnsavedChanges,
} from '@point/ui';
import { useQueryClient } from '@tanstack/react-query';

import { ApiProblem } from '../../lib/api/client';
import { useBranchAccess } from '../../lib/branches/access';
import { PUBLIC, branchValues, updateFormSchema } from '../../lib/branches/form-values';
import { useBranch, useUpdateBranch } from '../../lib/branches/queries';
import { screenProblem } from '../../lib/pos/problem';
import { useLiveToast } from '../../lib/website/live-toast';
import { websiteKeys } from '../../lib/website/website.keys';
import { BranchTextField } from '../branches/BranchFields';

// The card *On the website* of a branch screen (spec "The branch screen keeps the public card, the weekly
// hours and the closures" · P1.BR.04 · AD-FORM-01 / 02 / 08 · AD-RT-02 · AD-PERM-02 · task 7.4): the
// *Public* choice and the map link, saved through P1.BR.04 with `expected_updated_at`. A user with
// `branch.update` for the branch gets the form; anyone else sees the two values as text, read from the
// overview — a website-only holder holds no `branch.*` code, so `GET /v1/branches/<id>` is never called
// for them. A save shows the *Saved — live on the website* toast and the overview follows.

type OverviewBranch = WebsiteOverview['branches'][number];

/** Above the bottom navigation below 768 px, at the bottom of the window from 768 px (as BranchForm). */
const ACTION_BAR =
  'sticky bottom-[calc(--spacing(14)+1px+env(safe-area-inset-bottom))] z-10 flex items-center gap-2 border-t border-border bg-background py-3 md:bottom-0 md:justify-end';

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };

/** The banner of a stale save (AD-RT-02): the input stays, Reload shows the stored branch. */
export function ConflictBanner({
  onReload,
  testId,
}: Readonly<{ onReload: () => void | Promise<unknown>; testId: string }>) {
  const t = useTranslations('website.conflict');
  return (
    <div
      role="alert"
      data-testid={testId}
      className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-warning-subtle p-3"
    >
      <TriangleAlert aria-hidden className="size-5 shrink-0 text-warning" />
      <p className="min-w-0 flex-1 text-sm">{t('message')}</p>
      <Button onClick={onReload}>{t('reload')}</Button>
    </div>
  );
}

function CardForm({
  branch,
  siteOrigin,
  onSaved,
  onReload,
  onDirtyChange,
}: Readonly<{
  branch: Branch;
  siteOrigin: string;
  onSaved: (branch: Branch) => void;
  onReload: () => Promise<unknown>;
  onDirtyChange: (dirty: boolean) => void;
}>) {
  const t = useTranslations();
  const update = useUpdateBranch(branch.id);
  const client = useQueryClient();
  const live = useLiveToast();
  const stored = useMemo(() => branchValues(branch), [branch]);
  const schema = useMemo(() => updateFormSchema(stored, branch.updated_at), [stored, branch]);
  const form = useAppForm(schema, { defaultValues: stored });
  const isPublic = useTextField(form, 'is_public');
  const [alert, setAlert] = useState<Refusal | null>(null);
  const [conflict, setConflict] = useState(false);
  const dirty = form.formState.isDirty;
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);
  useUnsavedChanges(dirty);

  const submit = form.handleSubmit(async (body) => {
    setAlert(null);
    setConflict(false);
    try {
      const saved = await update.mutateAsync(body);
      await client.invalidateQueries({ queryKey: websiteKeys.all });
      live(siteOrigin, `/branches/${saved.code}`);
      onSaved(saved);
    } catch (error) {
      if (!(error instanceof ApiProblem)) {
        setAlert(NO_ANSWER);
      } else if (error.problem.code === ErrorCode.CONFLICT) {
        setConflict(true);
      } else {
        setAlert(applyProblem(form, error.problem));
      }
    }
  });

  const reload = async () => {
    setAlert(null);
    try {
      await onReload();
    } catch (error) {
      setAlert(error instanceof ApiProblem ? error.problem : NO_ANSWER);
    }
  };

  return (
    <form
      noValidate
      className="grid gap-4"
      data-testid="website-card-form"
      onSubmit={(event) => void submit(event)}
    >
      {conflict ? <ConflictBanner onReload={reload} testId="website-card-conflict" /> : null}
      {alert === null ? null : <FormAlert problem={alert} />}
      <ChoiceGroup
        label={t('website.card.public')}
        options={[
          { value: PUBLIC.SHOWN, label: t('website.status.public'), testId: 'website-card-public' },
          {
            value: PUBLIC.HIDDEN,
            label: t('website.status.hidden'),
            testId: 'website-card-hidden',
          },
        ]}
        value={isPublic.value === PUBLIC.HIDDEN ? PUBLIC.HIDDEN : PUBLIC.SHOWN}
        onChange={isPublic.onChange}
      />
      <BranchTextField
        form={form}
        name="map_url"
        label={t('website.card.map')}
        helper={t('website.card.map_help')}
        link
        maxLength={BranchLimits.LINK_MAX}
      />
      <div className={ACTION_BAR}>
        <Button
          type="submit"
          variant="primary"
          loading={form.formState.isSubmitting}
          data-testid="website-card-save"
        >
          {t('common.action.save')}
        </Button>
      </div>
    </form>
  );
}

/**
 * The form of a branch the user may change. It edits the branch as it was opened: a save or Reload starts it
 * again from the branch the API answered; so does a newer branch while the form holds no edit.
 */
function CardEditor({ id, siteOrigin }: Readonly<{ id: string; siteOrigin: string }>) {
  const branch = useBranch(id);
  const [base, setBase] = useState<Branch | undefined>(undefined);
  const [version, setVersion] = useState(0);
  const [dirty, setDirty] = useState(false);
  const loaded = branch.data;
  const restart = (next: Branch) => {
    setBase(next);
    setVersion((value) => value + 1);
    setDirty(false);
  };
  useEffect(() => {
    if (
      loaded !== undefined &&
      (base === undefined || (!dirty && loaded.updated_at !== base.updated_at))
    ) {
      restart(loaded);
    }
  });
  if (base === undefined) {
    if (branch.isError) {
      const { code, request_id } = screenProblem(branch.error);
      return (
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => branch.refetch()}
        />
      );
    }
    return (
      <div aria-busy="true" data-testid="website-card-loading">
        <Skeleton shape="row" count={2} />
      </div>
    );
  }
  const reload = async () => {
    const { data } = await branch.refetch({ throwOnError: true });
    if (data === undefined) throw new Error('GET /v1/branches/:id answered no branch');
    restart(data);
  };
  return (
    <CardForm
      key={version}
      branch={base}
      siteOrigin={siteOrigin}
      onSaved={restart}
      onReload={reload}
      onDirtyChange={setDirty}
    />
  );
}

export function OnWebsiteCard({
  branch,
  siteOrigin,
}: Readonly<{ branch: OverviewBranch; siteOrigin: string }>) {
  const t = useTranslations('website');
  const tNone = useTranslations('settings.value');
  const access = useBranchAccess();
  return (
    <section aria-labelledby="website-card-title" className="grid gap-4" data-testid="website-card">
      <h2 id="website-card-title" className="text-lg font-semibold">
        {t('card.title')}
      </h2>
      {access.update(branch.id) ? (
        <CardEditor id={branch.id} siteOrigin={siteOrigin} />
      ) : (
        <ReadOnlyFields
          fields={[
            {
              label: t('card.public'),
              value: branch.is_public ? t('status.public') : t('status.hidden'),
            },
            { label: t('card.map'), value: branch.map_url ?? tNone('none') },
          ]}
        />
      )}
    </section>
  );
}
