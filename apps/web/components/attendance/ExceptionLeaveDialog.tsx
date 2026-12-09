'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import {
  AttendanceExceptionStatus,
  type AttendanceException,
  DayPortion,
  type Problem,
  localized,
} from '@point/shared';
import { Button, ChoiceGroup, Dialog, FormAlert, Skeleton, toast } from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { useCoveringLeaves, useResolveException } from '../../lib/attendance/exceptions-queries';
import { useLeaveText } from '../../lib/leave/format';
import { useActiveLeaveTypes } from '../../lib/leave/queries';
import { useCan } from '../../lib/session/grants';

// "Leave" on an OPEN exception (add-attendance-records spec "An exception becomes leave, from an existing or a new
// leave" · P5.EXC.02 · P2.LV.01 / 03 · AD-ATT-03 · design D9 / D10): a sheet with the PENDING and APPROVED leaves
// of the employee that cover the date — each a **Link** — and, only for a caller with `leave.create` for the
// employee, **New leave**: the type (the ACTIVE ones) and the day portion. A refusal of the API (409
// `leave_overlap`, 422 `leave_not_covering`, 423, 403) stays in the sheet with the choices kept.

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };

export function ExceptionLeaveDialog({
  exception,
  onClose,
}: Readonly<{ exception: AttendanceException; onClose: () => void }>) {
  const t = useTranslations('attendance.exceptions');
  const tLeave = useTranslations('leave');
  const tCommon = useTranslations('common.action');
  const text = useLeaveText();
  const can = useCan();
  const resolve = useResolveException(exception.id);
  const covering = useCoveringLeaves(exception.employee.id, exception.business_date, true);
  const mayCreate = can('leave.create', { branchId: exception.branch_id });
  const types = useActiveLeaveTypes();
  const [creating, setCreating] = useState(false);
  const [type, setType] = useState<string | null>(null);
  const [portion, setPortion] = useState(String(DayPortion.FULL));
  const [alert, setAlert] = useState<Refusal | null>(null);

  const send = async (body: Parameters<typeof resolve.mutateAsync>[0]) => {
    setAlert(null);
    try {
      await resolve.mutateAsync(body);
      toast.success(t('resolved'));
      onClose();
    } catch (error) {
      setAlert(error instanceof ApiProblem ? error.problem : NO_ANSWER);
    }
  };
  const portionCode =
    Number(portion) === DayPortion.MORNING
      ? DayPortion.MORNING
      : Number(portion) === DayPortion.AFTERNOON
        ? DayPortion.AFTERNOON
        : DayPortion.FULL;

  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={t('leaveTitle', { name: exception.employee.display_name })}
      footer={<Button onClick={onClose}>{tCommon('close')}</Button>}
    >
      <div className="grid gap-4" data-testid="exception-leave">
        {alert === null ? null : <FormAlert problem={alert} data-testid="exception-leave-alert" />}
        <section className="grid gap-2">
          <h3 className="font-semibold">{t('leaveCovering')}</h3>
          {covering.data === undefined ? (
            <Skeleton shape="text" count={2} />
          ) : covering.data.length === 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="exception-leave-none">
              {t('leaveNone')}
            </p>
          ) : (
            <ul className="grid gap-2">
              {covering.data.map((leave) => (
                <li key={leave.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {text.typeName(leave)} · {text.dates(leave)}
                  </span>
                  <Button
                    loading={resolve.isPending}
                    onClick={() =>
                      send({ status: AttendanceExceptionStatus.LEAVE, leave_id: leave.id })
                    }
                    data-testid={`exception-leave-link-${leave.id}`}
                  >
                    {t('leaveLink')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
        {mayCreate ? (
          <section className="grid gap-3">
            {creating ? (
              <>
                <ChoiceGroup
                  label={tLeave('field.type')}
                  required
                  options={(types.data ?? []).map((item) => ({
                    value: item.id,
                    label: localized(item, 'name', text.locale),
                    testId: `exception-leave-type-${item.id}`,
                  }))}
                  value={type}
                  onChange={setType}
                />
                <ChoiceGroup
                  label={tLeave('field.portion')}
                  required
                  options={[DayPortion.FULL, DayPortion.MORNING, DayPortion.AFTERNOON].map(
                    (code) => ({
                      value: String(code),
                      label: text.portion(code),
                      testId: `exception-leave-portion-${code}`,
                    }),
                  )}
                  value={portion}
                  onChange={setPortion}
                />
                <Button
                  variant="primary"
                  disabled={type === null}
                  loading={resolve.isPending}
                  onClick={() =>
                    type === null
                      ? undefined
                      : send({
                          status: AttendanceExceptionStatus.LEAVE,
                          create_leave: { leave_type_id: type, day_portion: portionCode },
                        })
                  }
                  data-testid="exception-leave-create"
                >
                  {t('leaveCreate')}
                </Button>
              </>
            ) : (
              <Button onClick={() => setCreating(true)} data-testid="exception-leave-new">
                {t('newLeave')}
              </Button>
            )}
          </section>
        ) : null}
      </div>
    </Dialog>
  );
}
