'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import type { Locale } from '@point/i18n';
import { QR_REVOKE_REASON_MAX, errorMessageKey, formatDate, localized } from '@point/shared';
import {
  ALL_BRANCHES,
  Button,
  CardList,
  ChoiceGroup,
  ConfirmDialog,
  DataText,
  EmptyState,
  ErrorState,
  PageHeader,
  ReasonDialog,
  Skeleton,
  useGuardedRouter,
} from '@point/ui';

import { AttendanceQrCard } from '../../../../../../components/attendance/AttendanceQrCard';
import { useAttendanceQrAccess } from '../../../../../../lib/attendance/access';
import { useBranchQr, useBranchQrWrite } from '../../../../../../lib/attendance/queries';
import { screenProblem } from '../../../../../../lib/pos/problem';
import { useBranch } from '../../../../../../lib/session/branch';
import { MainQueryState, RefusedPage } from '../../../../../../lib/session/main-query-state';
import { useMe } from '../../../../../../lib/session/use-me';

// /team/attendance/qr?branch=<code> — Team › Attendance › Branch QR (add-attendance-clock spec "Branch QR
// shows the active code, its history and the two actions" · AD-QR-02 · AD-CONF-01 · AD-PERM-02 · AC-S3 ·
// AD-STATE-01 … 03): the branch's active code drawn from `qr_payload` under the staff header, its history,
// and the two actions — Regenerate (`attendance_qr.create`, confirmed) and Revoke (`attendance_qr.delete`,
// confirmed, optional reason) — each shown only to a caller who holds it for the branch. A branch with no
// code shows the empty state with *Issue code*. Nothing is stored on the device.

type Dialog = 'regenerate' | 'revoke' | null;

export function BranchQrScreen() {
  const t = useTranslations('attendance.qr');
  const tBranch = useTranslations('schedule.pattern');
  const tError = useTranslations();
  const locale = useLocale() as Locale;
  const access = useAttendanceQrAccess();
  const me = useMe().data;
  const context = useBranch();
  const router = useGuardedRouter();
  const pathname = usePathname();
  const search = useSearchParams();

  const branches = (me?.branches_in_scope ?? []).filter((item) => access.viewsAt(item.id));
  const asked = search.get('branch');
  // The header chip writes `?branch=all` for "All branches": that names no branch.
  const wanted = asked === ALL_BRANCHES ? null : asked;
  // A `?branch=` the caller cannot view is "not found" (the API answers 404 for a branch outside the scope),
  // never the caller's own branch instead; only an address without `?branch=` falls back to the header branch.
  const branch =
    wanted === null
      ? (branches.find((item) => item.id === context.branchId) ?? branches[0])
      : branches.find((item) => item.code === wanted);
  const qr = useBranchQr(branch?.id ?? null);
  const writes = useBranchQrWrite(branch?.id ?? '');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [failure, setFailure] = useState<string | null>(null);

  if (!access.any) return <RefusedPage code="forbidden" />;
  if (branch === undefined)
    return <RefusedPage code={wanted === null ? 'forbidden' : 'not_found'} />;
  const name = localized(branch, 'name', locale);
  const problemText = (error: unknown) =>
    (tError as unknown as (key: string) => string)(errorMessageKey(screenProblem(error).code));

  const issue = async () => {
    setFailure(null);
    try {
      await writes.issue.mutateAsync();
    } catch (error) {
      setFailure(problemText(error));
    }
  };

  let body;
  if (qr.data === undefined && qr.isError) {
    const { code, request_id } = screenProblem(qr.error);
    body = (
      <MainQueryState error={qr.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => qr.refetch()}
        />
      </MainQueryState>
    );
  } else if (qr.data === undefined) {
    body = <Skeleton shape="text" count={4} />;
  } else {
    const { active, history } = qr.data;
    body = (
      <>
        {active === null ? (
          <EmptyState
            title={t('empty')}
            action={{
              label: t('issue'),
              onPress: () => void issue(),
              allowed: access.createsAt(branch.id),
            }}
          />
        ) : (
          <>
            <AttendanceQrCard active={active} branchName={name} />
            <div className="flex flex-wrap gap-2">
              {access.createsAt(branch.id) ? (
                <Button onClick={() => setDialog('regenerate')} data-testid="qr-regenerate">
                  {t('regenerate')}
                </Button>
              ) : null}
              {access.deletesAt(branch.id) ? (
                <Button
                  variant="destructive"
                  onClick={() => setDialog('revoke')}
                  data-testid="qr-revoke"
                >
                  {t('revoke')}
                </Button>
              ) : null}
            </div>
          </>
        )}
        <section className="grid gap-2" aria-labelledby="qr-history-title">
          <h2 id="qr-history-title" className="text-lg font-semibold">
            {t('history')}
          </h2>
          <div data-testid="qr-history">
            <CardList
              rows={history}
              rowKey={(entry) => entry.id}
              card={(entry) => ({
                fields: [
                  <span key="issued" data-testid="qr-history-entry">
                    {t('issued', {
                      date: formatDate(entry.created_at, { locale }),
                      name: entry.created_by.display_name,
                    })}
                  </span>,
                  <span key="state" className="text-muted-foreground">
                    {entry.revoked_at === null || entry.revoked_by === null
                      ? t('active')
                      : t('revoked', {
                          date: formatDate(entry.revoked_at, { locale }),
                          name: entry.revoked_by.display_name,
                        })}
                  </span>,
                ],
              })}
            />
          </div>
        </section>
      </>
    );
  }

  return (
    <div className="grid w-full max-w-3xl gap-6" data-testid="branch-qr-screen">
      <title>{t('title')}</title>
      <PageHeader title={t('title')} subtitle={<DataText>{name}</DataText>} />
      {branches.length > 1 ? (
        <ChoiceGroup
          label={tBranch('branch')}
          options={branches.map((item) => ({
            value: item.id,
            label: localized(item, 'name', locale),
            testId: `qr-branch-${item.code}`,
          }))}
          value={branch.id}
          onChange={(id) => {
            const next = branches.find((item) => item.id === id);
            if (next !== undefined) router.replace(`${pathname}?branch=${next.code}`);
          }}
          data-testid="qr-branch"
        />
      ) : null}
      {failure === null ? null : (
        <p role="alert" className="text-destructive" data-testid="qr-failure">
          {failure}
        </p>
      )}
      {body}
      <ConfirmDialog
        open={dialog === 'regenerate'}
        title={t('regenerate')}
        consequence={t('regenerateConfirm')}
        confirmLabel={t('regenerate')}
        onConfirm={async () => {
          setDialog(null);
          await issue();
        }}
        onCancel={() => setDialog(null)}
      />
      <ReasonDialog
        open={dialog === 'revoke'}
        title={t('revoke')}
        consequence={t('revokeConfirm', { branch: name })}
        source={{ type: 'free' }}
        note="optional"
        noteMaxLength={QR_REVOKE_REASON_MAX}
        confirmLabel={t('revoke')}
        cancelLabel="goBack"
        destructive
        onConfirm={async (result) => {
          setFailure(null);
          try {
            await writes.revoke.mutateAsync(result.note ?? null);
          } catch (error) {
            setFailure(problemText(error));
          }
          setDialog(null);
        }}
        onCancel={() => setDialog(null)}
      />
    </div>
  );
}
