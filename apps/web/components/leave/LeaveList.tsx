'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import { type Leave } from '@point/shared';
import {
  Button,
  type DataTableColumn,
  DataTable,
  DataText,
  EmptyState,
  ErrorState,
  Pagination,
  StatusBadge,
  type PagedList,
} from '@point/ui';

import { useLeaveAccess } from '../../lib/leave/access';
import { useLeaveText } from '../../lib/leave/format';
import { screenProblem } from '../../lib/pos/problem';
import { MainQueryState } from '../../lib/session/main-query-state';
import { useMe } from '../../lib/session/use-me';

// The rows of a leave list (add-leave-requests spec "My leave and the request form" · "Team › Leave for
// holders of a leave code" · AD-LIST-01 / 02 / 05 / 06 · AD-STATE-01 … 04 · design D10): from 768 px a
// table, below it one card per leave; 25 rows at a time with Previous / Next. The first cell opens the
// drawer of the leave (`leave-row-<id>`). *My leave* adds **Edit** / **Cancel** to a row the user may
// change (PENDING). A failed first load shows the error state with Retry, a refused one the 403 / 404 page.

export interface LeaveListProps {
  readonly list: PagedList<Leave> & { readonly retry: () => void };
  /** Team › Leave names the employee in the first column; My leave names the type. */
  readonly team: boolean;
  /** A filter is on: the empty list reads "No leave matches this filter." */
  readonly filtered: boolean;
  readonly storageKey: string;
  readonly onOpen: (id: string) => void;
  readonly onEdit?: (leave: Leave) => void;
  readonly onCancel?: (leave: Leave) => void;
  readonly empty?: ReactNode;
}

export function LeaveList({
  list,
  team,
  filtered,
  storageKey,
  onOpen,
  onEdit,
  onCancel,
  empty,
}: LeaveListProps) {
  const t = useTranslations('leave');
  const text = useLeaveText();
  const access = useLeaveAccess();
  const me = useMe().data;

  const open = (leave: Leave) => (
    <button
      type="button"
      className="min-h-11 text-start font-semibold text-primary underline"
      data-testid={`leave-row-${leave.id}`}
      onClick={() => onOpen(leave.id)}
    >
      <DataText>{team ? text.employeeName(leave) : text.typeName(leave)}</DataText>
    </button>
  );
  const rowActions = (leave: Leave): ReactNode => {
    const actions = access.actions(leave);
    if ((!actions.edit || onEdit === undefined) && (!actions.cancel || onCancel === undefined)) {
      return null;
    }
    return (
      <span className="flex flex-wrap gap-2">
        {actions.edit && onEdit !== undefined ? (
          <Button onClick={() => onEdit(leave)} data-testid={`leave-edit-${leave.id}`}>
            {t('action.edit')}
          </Button>
        ) : null}
        {actions.cancel && onCancel !== undefined ? (
          <Button onClick={() => onCancel(leave)} data-testid={`leave-cancel-${leave.id}`}>
            {t('action.cancel')}
          </Button>
        ) : null}
      </span>
    );
  };
  const hasActions = onEdit !== undefined || onCancel !== undefined;

  const columns: readonly DataTableColumn<Leave>[] = [
    {
      key: 'first',
      header: team ? t('field.employee') : t('field.type'),
      kind: 'custom',
      render: open,
    },
    ...(team
      ? [
          {
            key: 'type',
            header: t('field.type'),
            kind: 'text' as const,
            value: (leave: Leave) => text.typeName(leave),
          },
        ]
      : []),
    { key: 'dates', header: t('field.dates'), kind: 'text', value: (leave) => text.dates(leave) },
    {
      key: 'portion',
      header: t('field.portion'),
      kind: 'text',
      value: (leave) => text.portion(leave.day_portion),
    },
    {
      key: 'status',
      header: t('field.status'),
      kind: 'custom',
      render: (leave) => <StatusBadge table="leaves" code={leave.status} />,
    },
    ...(hasActions
      ? [
          {
            key: 'actions',
            header: '',
            kind: 'custom' as const,
            render: rowActions,
          },
        ]
      : []),
  ];

  if (list.items.length === 0 && list.error !== null) {
    const { code, request_id } = screenProblem(list.error);
    return (
      <MainQueryState error={list.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={list.retry}
        />
      </MainQueryState>
    );
  }
  if (!list.loading && list.items.length === 0) {
    return filtered ? (
      <EmptyState title={t('list.emptyFiltered')} />
    ) : (
      (empty ?? <EmptyState title={t('list.empty')} />)
    );
  }
  return (
    <>
      <DataTable
        columns={columns}
        rows={list.items}
        rowKey={(leave) => leave.id}
        card={(leave) => {
          const actions = rowActions(leave);
          const when = [
            ...(team ? [text.typeName(leave)] : []),
            text.dates(leave),
            text.portion(leave.day_portion),
          ].join(' · ');
          return {
            fields:
              actions === null
                ? [
                    open(leave),
                    <span key="when">{when}</span>,
                    <StatusBadge key="status" table="leaves" code={leave.status} />,
                  ]
                : [
                    open(leave),
                    <span key="when">{when}</span>,
                    <StatusBadge key="status" table="leaves" code={leave.status} />,
                    <span key="actions">{actions}</span>,
                  ],
          };
        }}
        userId={me?.user.id ?? ''}
        storageKey={storageKey}
        loading={list.loading}
      />
      <Pagination list={list} />
    </>
  );
}
