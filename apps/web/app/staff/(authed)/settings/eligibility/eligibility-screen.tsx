'use client';

import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import type { Locale } from '@point/i18n';
import {
  type EligibilityMatrix,
  type Problem,
  type WarningDto,
  localized,
  todayMmt,
} from '@point/shared';
import {
  ChoiceGroup,
  DataText,
  DateInput,
  EmptyState,
  EligibilityGrid,
  ErrorState,
  FormAlert,
  FormField,
  PageHeader,
  Skeleton,
  toast,
  useGuardedRouter,
  useNow,
  useUnsavedChanges,
} from '@point/ui';

import { BookingWarnings } from '../../../../../components/booking/BookingWarnings';
import { useEligibilityAccess } from '../../../../../lib/eligibility/access';
import {
  type DirtyMap,
  EMPTY_DIRTY,
  itemsOf,
  loadedCell,
  setEligible,
  setHome,
  stateOf,
  tickColumn,
  tickRow,
} from '../../../../../lib/eligibility/grid-state';
import { useEligibilityMatrix, useSetEligibility } from '../../../../../lib/eligibility/queries';
import { screenProblem } from '../../../../../lib/pos/problem';
import { useBranch } from '../../../../../lib/session/branch';
import { MainQueryState, RefusedPage } from '../../../../../lib/session/main-query-state';

// /settings/eligibility — Settings › Eligibility (add-service-eligibility spec "Settings › Eligibility shows
// one branch's matrix from a date" and "The matrix is edited and saved as one bulk set" · AD-SVC-03 ·
// AD-NAV-02 / 04 · AD-PERM-02 / 04 · AD-FORM-04 / 08 · AD-STATE-01 … 04 · AD-TOAST-01 · owner EL3 · design
// D6): one branch (the selector offers the branches the caller's eligibility grants cover; the default is the
// branch context) and a "From" date that opens on today in Myanmar Time, the grid of that date, and Save —
// one P2.ELG.02 with the cells that changed. A date before today, or a holder without `eligibility.update`
// for the branch, gets the same grid read-only. Branch and date live in the address, so Back restores them;
// changing either with unsaved ticks asks "Discard changes?" (the unsaved-changes guard).

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const PATH = '/settings/eligibility';

export function EligibilityScreen() {
  const t = useTranslations('eligibility');
  const common = useTranslations('common');
  const locale = useLocale() as Locale;
  const search = useSearchParams();
  const router = useGuardedRouter();
  const access = useEligibilityAccess();
  const context = useBranch();
  const today = todayMmt(useNow());

  const asked = search.get('branch');
  const branchId =
    access.branches.find((branch) => branch.id === asked)?.id ??
    access.branches.find((branch) => branch.id === context.branchId)?.id ??
    access.branches[0]?.id;
  const askedFrom = search.get('from');
  const from = askedFrom !== null && DATE.test(askedFrom) ? askedFrom : today;
  const identity = `${branchId ?? ''}|${from}`;

  const matrix = useEligibilityMatrix(branchId, from, access.any);
  const save = useSetEligibility(branchId ?? '');
  // The dirty map belongs to one branch and date: another identity starts clean (the guard has asked).
  const [edit, setEdit] = useState<{ readonly identity: string; readonly dirty: DirtyMap }>({
    identity,
    dirty: EMPTY_DIRTY,
  });
  const [refusal, setRefusal] = useState<Pick<Problem, 'code' | 'request_id'> | null>(null);
  // The bookings an un-tick leaves behind (D-BKG-19), kept until the next save; the branch and date they belong to.
  const [kept, setKept] = useState<{
    readonly identity: string;
    readonly warnings: readonly WarningDto[];
  }>({ identity, warnings: [] });
  const dirty = edit.identity === identity ? edit.dirty : EMPTY_DIRTY;
  useUnsavedChanges(dirty.size > 0);

  if (!access.any) return <RefusedPage code="forbidden" />;

  const change = (next: DirtyMap) => {
    setRefusal(null);
    setEdit({ identity, dirty: next });
  };
  const open = (next: { readonly branch?: string; readonly from?: string }) => {
    const query = new URLSearchParams({
      branch: next.branch ?? branchId ?? '',
      from: next.from ?? from,
    });
    router.push(`${PATH}?${query.toString()}`);
  };

  const data: EligibilityMatrix | undefined = matrix.data;
  const editable = branchId !== undefined && access.canUpdate(branchId) && from >= today;
  const nameOfBranch = (branch: (typeof access.branches)[number]) =>
    localized(branch, 'name', locale);

  const submit = async () => {
    if (data === undefined || branchId === undefined) return;
    const items = itemsOf(data, dirty);
    if (items.length === 0) return;
    try {
      const answer = await save.mutateAsync({ effective_from: from, items });
      setKept({ identity, warnings: answer.warnings });
      setRefusal(null);
      setEdit({ identity, dirty: EMPTY_DIRTY });
      toast.success(t('toast.saved'));
    } catch (error) {
      // Not tied to a field: the inline alert at the top of the grid, the ticks stay (AD-FORM-04).
      const { code, request_id } = screenProblem(error);
      setRefusal({ code, request_id });
    }
  };

  let body;
  if (data === undefined && matrix.isError) {
    const { code, request_id } = screenProblem(matrix.error);
    body = (
      <MainQueryState error={matrix.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => matrix.refetch()}
        />
      </MainQueryState>
    );
  } else if (data === undefined) {
    body = <Skeleton shape="row" count={5} />;
  } else if (data.employees.length === 0) {
    body = <EmptyState title={t('empty.noEmployees')} />;
  } else if (data.services.length === 0) {
    body = <EmptyState title={t('empty.noServices')} />;
  } else {
    body = (
      <EligibilityGrid
        employees={data.employees.map((employee) => ({
          id: employee.employee_id,
          name: employee.display_name,
        }))}
        services={data.services.map((service) => ({
          id: service.service_id,
          name: localized(service, 'name', locale),
        }))}
        editable={editable}
        cellOf={(employeeId, serviceId) => {
          const state = stateOf(data, dirty, employeeId, serviceId);
          const stored = loadedCell(data, employeeId, serviceId);
          return {
            eligible: state.eligible,
            home: state.home_allowed,
            from: stored?.effective_from ?? null,
            until: stored?.effective_to ?? null,
            changed: dirty.has(`${employeeId}:${serviceId}`),
          };
        }}
        onEligible={(employeeId, serviceId, eligible) =>
          change(setEligible(data, dirty, employeeId, serviceId, eligible))
        }
        onHome={(employeeId, serviceId, home) =>
          change(setHome(data, dirty, employeeId, serviceId, home))
        }
        onTickRow={(employeeId) => change(tickRow(data, dirty, employeeId))}
        onTickColumn={(serviceId) => change(tickColumn(data, dirty, serviceId))}
      />
    );
  }

  return (
    <div className="grid w-full min-w-0 grid-cols-1 gap-6" data-testid="eligibility-screen">
      <title>{t('title')}</title>
      <PageHeader
        title={t('title')}
        primary={{
          label: common('action.save'),
          allowed: editable,
          onPress: submit,
          testId: 'eligibility-save',
        }}
      />
      <div className="flex flex-wrap items-start gap-4">
        {branchId === undefined ? null : (
          <ChoiceGroup
            label={t('branch')}
            options={access.branches.map((branch) => ({
              value: branch.id,
              label: nameOfBranch(branch),
              testId: `eligibility-branch-${branch.code}`,
            }))}
            value={branchId}
            onChange={(value) => open({ branch: value })}
          />
        )}
        <FormField label={t('from')} helper={t('fromHelp')}>
          {(control) => (
            <DateInput
              {...control}
              value={from}
              onChange={(value) => {
                if (value !== null && value !== from) open({ from: value });
              }}
            />
          )}
        </FormField>
      </div>
      {data !== undefined && !editable ? (
        <p className="text-sm text-muted-foreground" data-testid="eligibility-read-only">
          <DataText>{from < today ? t('readOnly.past') : t('readOnly.noRight')}</DataText>
        </p>
      ) : null}
      {refusal === null ? null : <FormAlert problem={refusal} data-testid="eligibility-alert" />}
      {body}
      {kept.identity !== identity || data === undefined ? null : (
        <BookingWarnings
          warnings={kept.warnings}
          names={{
            employee: (id) =>
              data.employees.find((employee) => employee.employee_id === id)?.display_name,
            service: (id) => {
              const found = data.services.find((service) => service.service_id === id);
              return found === undefined ? undefined : localized(found, 'name', locale);
            },
          }}
        />
      )}
    </div>
  );
}
