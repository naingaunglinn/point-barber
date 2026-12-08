'use client';

import { useTranslations } from 'next-intl';

import { type StockTransfer, StockTransferStatus, formatDateTime, formatTime } from '@point/shared';
import {
  ErrorState,
  LockBanner,
  PageHeader,
  ReadOnlyFields,
  Skeleton,
  StatusBadge,
  Stepper,
} from '@point/ui';

import { ReceiveForm } from '../../../../../../components/transfers/ReceiveForm';
import { TransferDraftForm } from '../../../../../../components/transfers/TransferDraftForm';
import { TransferLines } from '../../../../../../components/transfers/TransferLines';
import { screenProblem } from '../../../../../../lib/pos/problem';
import { useRealtime } from '../../../../../../lib/realtime/use-realtime';
import { MainQueryState } from '../../../../../../lib/session/main-query-state';
import { useTransfer } from '../../../../../../lib/transfers/queries';
import { TRANSFERS_REALTIME_MAP } from '../../../../../../lib/transfers/transfers-map';
import { useBranchName } from '../../../../../../lib/transfers/use-names';

// /stock/transfers/[id] — one transfer (add-stock-transfers spec "The transfers screens" · "The receive form starts
// from the sent quantities" · AD-STK-04 · AD-WIZ-01 · AD-DET-03 · AD-CONF-02 · design D11 · task 6.4): the steps
// Draft → Sent → Received; a DRAFT the caller may edit is the draft form (Save, Send, Cancel); a SENT, RECEIVED or
// CANCELLED transfer shows the lock banner (state, who, when — for SENT with the correction "Receive 0 with a
// reason at the receiving branch") and the lines as text; `can_receive` adds the receive form. What the page
// offers comes from the transfer's own `actions` and `can_receive` — never from a code the screen guesses — so
// the receiver, who holds none, opens it from Today. A refusal (403, 404) is the page's state.

const STEPS = ['draft', 'sent', 'received'] as const;

function stepsOf(status: StockTransfer['status']) {
  const at = status === StockTransferStatus.DRAFT ? 0 : status === StockTransferStatus.SENT ? 1 : 2;
  return STEPS.map((key, index) => ({
    key,
    state: index < at ? ('done' as const) : index === at ? ('current' as const) : ('todo' as const),
  }));
}

function TransferView({
  transfer,
  reload,
}: Readonly<{ transfer: StockTransfer; reload: () => Promise<StockTransfer | undefined> }>) {
  const t = useTranslations('transfers');
  const branchName = useBranchName();
  const route = t('route', {
    from: branchName(transfer.from_branch_id),
    to: branchName(transfer.to_branch_id),
  });
  const { status } = transfer;
  const editing = status === StockTransferStatus.DRAFT && transfer.actions.can_edit;
  const receiving = status === StockTransferStatus.SENT && transfer.can_receive;

  const lock = (() => {
    if (status === StockTransferStatus.SENT) {
      return t('lock.sent', {
        name: transfer.sent_by?.display_name ?? '',
        time: transfer.sent_at === null ? '' : formatTime(transfer.sent_at, { locale: 'en' }),
      });
    }
    if (status === StockTransferStatus.RECEIVED) {
      return t('lock.received', {
        name: transfer.received_by?.display_name ?? '',
        time:
          transfer.received_at === null ? '' : formatTime(transfer.received_at, { locale: 'en' }),
      });
    }
    if (status === StockTransferStatus.CANCELLED) {
      return t('lock.cancelled', {
        time:
          transfer.cancelled_at === null
            ? ''
            : formatDateTime(transfer.cancelled_at, { locale: 'en' }),
      });
    }
    return null;
  })();

  return (
    <div className="mx-auto grid w-full max-w-[960px] gap-6" data-testid="transfer-page">
      <title>{t('detail.title')}</title>
      <PageHeader title={t('detail.title')} subtitle={route} />
      {status === StockTransferStatus.CANCELLED ? null : (
        <Stepper
          steps={stepsOf(status).map((step) => ({
            key: step.key,
            label: t(`steps.${step.key}`),
            state: step.state,
          }))}
        />
      )}
      {lock === null ? null : <LockBanner message={lock} />}
      {editing ? (
        <TransferDraftForm transfer={transfer} onReload={reload} />
      ) : (
        <>
          <ReadOnlyFields
            fields={[
              { label: t('field.from'), value: branchName(transfer.from_branch_id) },
              { label: t('field.to'), value: branchName(transfer.to_branch_id) },
              {
                label: t('field.receiver'),
                value: transfer.receiver_employee?.display_name ?? t('receiver.all'),
              },
              {
                label: t('column.status'),
                value: <StatusBadge table="stock_transfers" code={status} />,
              },
              ...(transfer.notes === null
                ? []
                : [{ label: t('field.notes'), value: transfer.notes }]),
            ]}
          />
          <section className="grid gap-3" aria-labelledby="transfer-lines-title">
            <h2 id="transfer-lines-title" className="text-lg font-semibold">
              {t('field.lines')}
            </h2>
            {receiving ? (
              <ReceiveForm transfer={transfer} />
            ) : (
              <TransferLines items={transfer.items} />
            )}
          </section>
        </>
      )}
    </div>
  );
}

export function TransferScreen({ id }: Readonly<{ id: string }>) {
  useRealtime(TRANSFERS_REALTIME_MAP);
  const transfer = useTransfer(id);
  const { data, error } = transfer;
  if (data === undefined && error !== null) {
    const { code, request_id } = screenProblem(error);
    return (
      <MainQueryState error={error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => void transfer.refetch()}
        />
      </MainQueryState>
    );
  }
  if (data === undefined) return <Skeleton shape="row" count={3} />;
  return <TransferView transfer={data} reload={async () => (await transfer.refetch()).data} />;
}
