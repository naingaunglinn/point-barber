'use client';

import { useTranslations } from 'next-intl';

import { type AttachmentView, EMPLOYEE_DOCUMENT_MAX } from '@point/shared';
import {
  type CardFields,
  DataTable,
  type DataTableColumn,
  DataText,
  DateText,
  EmptyState,
  ErrorState,
  Skeleton,
} from '@point/ui';

import {
  documentSize,
  documentTypeName,
  useEmployeeDocuments,
} from '../../lib/employees/documents';
import type { EmployeeTabProps } from '../../lib/employees/registry';
import { screenProblem } from '../../lib/pos/problem';
import { useMe } from '../../lib/session/use-me';

// The Documents tab (add-employee-documents spec "The Documents tab lists the files with their facts, an empty
// state and a card layout on a phone" · AD-EMP-02 · AD-STATE-01 – 03 · AD-CMP-07 · AD-LIST-02 · P8.DOC.01): a
// table from 768 px and cards below — *File name*, *Type*, *Size*, *Added by*, *Added on* — and the count
// `{count} of 20 documents`. A skeleton while loading, the empty state for no file, the calm error with a
// *Retry*. The list asks for no signed link: no thumbnail, so opening the tab writes no `employee.document_view`
// row (owner ED3 = A). The tab is registered for a company-scope holder of `employee.documents` only
// (lib/employees/employee-tabs.tsx), so it needs no check of its own. Adding, viewing, downloading and removing
// come with the next part of the change.

export function DocumentsTab({ employee }: EmployeeTabProps) {
  const t = useTranslations('employee');
  const me = useMe().data;
  const documents = useEmployeeDocuments(employee.id);

  if (documents.data === undefined) {
    if (documents.isError) {
      const { code, request_id } = screenProblem(documents.error);
      return (
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => documents.refetch()}
        />
      );
    }
    return (
      <div aria-busy="true" data-testid="employee-documents-loading">
        <Skeleton shape="row" count={3} />
      </div>
    );
  }
  const rows = documents.data;
  const count = (
    <p className="text-sm text-muted-foreground" data-testid="employee-documents-count">
      {t('documents.count', { count: rows.length, max: EMPLOYEE_DOCUMENT_MAX })}
    </p>
  );
  if (rows.length === 0) {
    return (
      <div className="grid gap-3" data-testid="employee-documents">
        {count}
        <EmptyState title={t('documents.empty')} />
      </div>
    );
  }

  const name = (document: AttachmentView) => (
    <span className="font-semibold" data-testid={`document-row-${document.id}`}>
      <DataText>{document.file_name}</DataText>
    </span>
  );
  const columns: readonly DataTableColumn<AttachmentView>[] = [
    { key: 'name', header: t('documents.col.name'), kind: 'custom', render: name },
    {
      key: 'type',
      header: t('documents.col.type'),
      kind: 'text',
      value: (document) => documentTypeName(document.mime_type),
    },
    {
      key: 'size',
      header: t('documents.col.size'),
      kind: 'text',
      value: (document) => documentSize(document.size_bytes),
    },
    {
      key: 'addedBy',
      header: t('documents.col.addedBy'),
      kind: 'custom',
      render: (document) => <DataText>{document.uploaded_by.display_name}</DataText>,
    },
    {
      key: 'addedOn',
      header: t('documents.col.addedOn'),
      kind: 'custom',
      render: (document) => <DateText value={document.uploaded_at} mode="datetime" />,
    },
  ];

  return (
    <div className="grid gap-3" data-testid="employee-documents">
      {count}
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(document) => document.id}
        card={(document) => ({
          fields: [
            name(document),
            <span key="facts" className="text-sm">
              {documentTypeName(document.mime_type)}
              {' · '}
              {documentSize(document.size_bytes)}
            </span>,
            <span key="added" className="text-sm text-muted-foreground">
              <DataText>{document.uploaded_by.display_name}</DataText>
              {' · '}
              <DateText value={document.uploaded_at} mode="datetime" />
            </span>,
          ] satisfies CardFields,
        })}
        userId={me?.user.id ?? ''}
        storageKey="employee-documents"
      />
    </div>
  );
}
