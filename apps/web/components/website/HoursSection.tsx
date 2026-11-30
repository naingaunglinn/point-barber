'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';

import type { Locale } from '@point/i18n';
import {
  type BranchHoursWeek,
  type BranchHoursWriteBody,
  ErrorCode,
  type Problem,
  errorMessageKey,
  formatTime,
  formatWeekday,
} from '@point/shared';
import {
  Button,
  ChoiceGroup,
  ErrorState,
  FormAlert,
  Skeleton,
  Switch,
  applyProblem,
  fieldErrorOf,
  useAppForm,
  useTextField,
  useUnsavedChanges,
} from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { screenProblem } from '../../lib/pos/problem';
import {
  type HoursFormValues,
  hoursFormSchema,
  hoursValues,
  timeOptions,
} from '../../lib/website/hours-values';
import { useLiveToast } from '../../lib/website/live-toast';
import { useHours, useSaveHours } from '../../lib/website/queries';
import { ConflictBanner } from './OnWebsiteCard';

// The weekly hours of a branch (spec "The branch screen keeps the public card, the weekly hours and the
// closures" · P8.WEB.03 / 04 · P8-RULE-12 · owner WM3 ★ · AD-FORM-01 / 02 / 04 / 08 · AD-RT-02 · task 7.4):
// Monday – Sunday, each with a *Closed* switch and two times, the per-day error under its day, the
// `conflict` banner with Reload, and the unsaved-changes guard. A user without `website.update` for the
// branch sees the week as text. A branch with no hour rows starts with every day closed.

type HoursForm = ReturnType<typeof useAppForm<HoursFormValues, BranchHoursWriteBody>>;

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };

function DayRow({
  form,
  index,
  dayOfWeek,
}: Readonly<{ form: HoursForm; index: number; dayOfWeek: number }>) {
  const t = useTranslations('website.hours');
  const tError = useTranslations();
  const locale = useLocale() as Locale;
  const day = formatWeekday(dayOfWeek, { locale });
  const opens = useTextField(form, `days.${index}.opens_at`);
  const closes = useTextField(form, `days.${index}.closes_at`);
  const error = fieldErrorOf(form.formState.errors, `days.${index}`);
  const errorId = `website-hours-error-${index}`;
  const isClosed = form.watch(`days.${index}.is_closed`);
  const opening = opens.value;
  const closing = closes.value;
  const labelId = `website-hours-day-${index}`;
  // A change to the day takes its message away; Save checks it again.
  const setClosed = (next: boolean) => {
    form.setValue(`days.${index}.is_closed`, next, { shouldDirty: true });
    if (next) {
      opens.onChange('');
      closes.onChange('');
    }
    form.clearErrors(`days.${index}`);
  };
  const pick = (field: typeof opens) => (next: string) => {
    field.onChange(next);
    form.clearErrors(`days.${index}`);
  };
  return (
    <li
      className="grid gap-2 py-3 sm:grid-cols-[6rem_auto_1fr] sm:items-start"
      data-testid={`website-hours-row-${dayOfWeek}`}
    >
      <span id={labelId} className="font-semibold">
        {day}
      </span>
      <label className="flex items-center gap-2">
        <Switch
          checked={isClosed}
          aria-labelledby={labelId}
          data-testid={`website-hours-closed-${dayOfWeek}`}
          onChange={setClosed}
        />
        <span>{t('closed')}</span>
      </label>
      {isClosed ? null : (
        <div className="grid gap-2 sm:grid-cols-2">
          <ChoiceGroup
            aria-label={`${day} — ${t('opens')}`}
            options={timeOptions(opening)}
            value={opening === '' ? null : opening}
            onChange={pick(opens)}
            invalidBy={error === undefined ? undefined : errorId}
            data-testid={`website-hours-opens-${dayOfWeek}`}
          />
          <ChoiceGroup
            aria-label={`${day} — ${t('closes')}`}
            options={timeOptions(closing)}
            value={closing === '' ? null : closing}
            onChange={pick(closes)}
            invalidBy={error === undefined ? undefined : errorId}
            data-testid={`website-hours-closes-${dayOfWeek}`}
          />
        </div>
      )}
      {error === undefined ? null : (
        <p
          id={errorId}
          className="text-sm text-destructive sm:col-span-3"
          data-testid={`website-hours-error-${dayOfWeek}`}
        >
          {tError(errorMessageKey(error.code), error.params)}
        </p>
      )}
    </li>
  );
}

function HoursForm({
  branchId,
  siteOrigin,
  branchCode,
  week,
  onSaved,
  onReload,
  onDirtyChange,
}: Readonly<{
  branchId: string;
  siteOrigin: string;
  branchCode: string;
  week: BranchHoursWeek;
  onSaved: (week: BranchHoursWeek) => void;
  onReload: () => Promise<unknown>;
  onDirtyChange: (dirty: boolean) => void;
}>) {
  const t = useTranslations();
  const save = useSaveHours(branchId);
  const live = useLiveToast();
  const stored = useMemo(() => hoursValues(week), [week]);
  const schema = useMemo(() => hoursFormSchema(week.updated_at), [week.updated_at]);
  const form = useAppForm(schema, { defaultValues: stored });
  const [alert, setAlert] = useState<Refusal | null>(null);
  const [conflict, setConflict] = useState(false);
  const dirty = form.formState.isDirty;
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);
  useUnsavedChanges(dirty);

  const submit = form.handleSubmit(async (body) => {
    setAlert(null);
    setConflict(false);
    try {
      const saved = await save.mutateAsync(body);
      live(siteOrigin, `/branches/${branchCode}`);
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
      data-testid="website-hours-form"
      onSubmit={(event) => void submit(event)}
    >
      {conflict ? <ConflictBanner onReload={reload} testId="website-hours-conflict" /> : null}
      {alert === null ? null : <FormAlert problem={alert} />}
      {week.configured ? null : (
        <p className="text-sm text-muted-foreground" data-testid="website-hours-unset">
          {t('website.hours.not_configured')}
        </p>
      )}
      <ul className="grid divide-y divide-border">
        {stored.days.map((day, index) => (
          <DayRow key={day.day_of_week} form={form} index={index} dayOfWeek={day.day_of_week} />
        ))}
      </ul>
      <div>
        <Button
          type="submit"
          variant="primary"
          loading={form.formState.isSubmitting}
          data-testid="website-hours-save"
        >
          {t('common.action.save')}
        </Button>
      </div>
    </form>
  );
}

function HoursText({ week }: Readonly<{ week: BranchHoursWeek }>) {
  const t = useTranslations('website.hours');
  const locale = useLocale() as Locale;
  const days = hoursValues(week).days;
  return (
    <div className="grid gap-2">
      {week.configured ? null : (
        <p className="text-sm text-muted-foreground">{t('not_configured')}</p>
      )}
      <dl className="grid gap-1" data-testid="website-hours-text">
        {days.map((day) => (
          <div
            key={day.day_of_week}
            className="flex gap-3"
            data-testid={`website-hours-text-${day.day_of_week}`}
          >
            <dt className="w-24 font-semibold">{formatWeekday(day.day_of_week, { locale })}</dt>
            <dd>
              {day.is_closed
                ? t('closed')
                : `${formatTime(day.opens_at, { locale })} – ${formatTime(day.closes_at, { locale })}`}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function HoursSection({
  branchId,
  branchCode,
  siteOrigin,
  editable,
}: Readonly<{ branchId: string; branchCode: string; siteOrigin: string; editable: boolean }>) {
  const t = useTranslations('website.hours');
  const hours = useHours(branchId, true);
  const [base, setBase] = useState<BranchHoursWeek | undefined>(undefined);
  const [version, setVersion] = useState(0);
  const [dirty, setDirty] = useState(false);
  const loaded = hours.data;
  const restart = (next: BranchHoursWeek) => {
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
  let content;
  if (base === undefined && hours.isError) {
    const { code, request_id } = screenProblem(hours.error);
    content = (
      <ErrorState
        problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
        onRetry={() => hours.refetch()}
      />
    );
  } else if (base === undefined) {
    content = (
      <div aria-busy="true" data-testid="website-hours-loading">
        <Skeleton shape="row" count={7} />
      </div>
    );
  } else if (!editable) {
    content = <HoursText week={loaded ?? base} />;
  } else {
    const reload = async () => {
      const { data } = await hours.refetch({ throwOnError: true });
      if (data === undefined) throw new Error('GET hours answered no week');
      restart(data);
    };
    content = (
      <HoursForm
        key={version}
        branchId={branchId}
        branchCode={branchCode}
        siteOrigin={siteOrigin}
        week={base}
        onSaved={restart}
        onReload={reload}
        onDirtyChange={setDirty}
      />
    );
  }
  return (
    <section
      aria-labelledby="website-hours-title"
      className="grid gap-4"
      data-testid="website-hours"
    >
      <h2 id="website-hours-title" className="text-lg font-semibold">
        {t('title')}
      </h2>
      {content}
    </section>
  );
}
