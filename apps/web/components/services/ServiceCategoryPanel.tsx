'use client';

import { TriangleAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { z } from 'zod';

import type { Locale } from '@point/i18n';
import {
  ErrorCode,
  type Problem,
  type ServiceCategoryDto,
  ServiceCategoryStatus,
  localized,
} from '@point/shared';
import {
  Button,
  ConfirmDialog,
  DataText,
  ErrorState,
  FormAlert,
  Skeleton,
  StatusBadge,
  toast,
} from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { screenProblem } from '../../lib/pos/problem';
import type { ServiceAccess } from '../../lib/services/access';
import {
  useArchiveServiceCategory,
  useReorderServiceCategories,
  useServiceCategories,
} from '../../lib/services/queries';
import { MainQueryState } from '../../lib/session/main-query-state';
import { ReorderList } from '../settings/ReorderList';
import { ServiceCategoryDialog } from './ServiceCategoryDialog';

// The category panel of Settings › Services & categories (add-service-catalogue spec "The service list and the
// category panel" · AD-SET-04 · P2.CAT.01 – 05 · design D11 · task 7.3): the non-archived categories in catalogue
// order as the shared reorder list, each with its `service_count` and status, Rename (the dialog holds Status),
// Archive through a confirm dialog and one "Save order" that sends every non-archived id. An archive the API
// refuses as `category_in_use` shows its message with the count and the category stays. The writes need
// company-scope codes: `service.create` (Add), `service.update` (rename, order), `service.delete` (archive); a
// holder of less sees the rows and the counts only.

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };

const inUseContext = z.object({ count: z.number() });

/** A refusal as the panel shows it: `category_in_use` with its count, any other as the form alert. */
function Alert({ problem }: Readonly<{ problem: Problem | Refusal }>) {
  const t = useTranslations('error');
  const context = inUseContext.safeParse('context' in problem ? problem.context : undefined);
  if (problem.code === ErrorCode.CATEGORY_IN_USE && context.success) {
    return (
      <div
        role="alert"
        data-testid="category-alert"
        className="flex gap-2 rounded-md border border-destructive p-3 text-sm text-destructive"
      >
        <TriangleAlert aria-hidden className="size-5 shrink-0" />
        <p>{t('category_in_use', { count: context.data.count })}</p>
      </div>
    );
  }
  return <FormAlert problem={problem} data-testid="category-alert" />;
}

export function ServiceCategoryPanel({ access }: Readonly<{ access: ServiceAccess }>) {
  const t = useTranslations('services.category');
  const locale = useLocale() as Locale;
  const headingId = useId();
  const [open, setOpen] = useState<{ readonly category?: ServiceCategoryDto } | null>(null);
  const [archiving, setArchiving] = useState<ServiceCategoryDto | null>(null);
  const [alert, setAlert] = useState<Problem | Refusal | null>(null);
  const categories = useServiceCategories();
  const reorder = useReorderServiceCategories();
  const archive = useArchiveServiceCategory();

  const rows = (categories.data ?? []).filter((category) => category.archived_at === null);
  const name = (category: ServiceCategoryDto) => localized(category, 'name', locale);

  const run = async (action: () => Promise<unknown>, done: string) => {
    setAlert(null);
    try {
      await action();
      toast.success(done);
    } catch (error) {
      setAlert(error instanceof ApiProblem ? error.problem : NO_ANSWER);
    }
  };

  const confirmArchive = async () => {
    const category = archiving;
    setArchiving(null);
    if (category === null) return;
    await run(() => archive.mutateAsync(category.id), t('toast.archived'));
  };

  const renderItem = (category: ServiceCategoryDto) => (
    <div className="flex flex-wrap items-center gap-2">
      <span className="font-semibold" data-testid={`category-row-${category.id}`}>
        <DataText>{name(category)}</DataText>
      </span>
      <span className="text-sm text-muted-foreground" data-testid={`category-count-${category.id}`}>
        {category.service_count ?? 0}
      </span>
      {category.status === ServiceCategoryStatus.INACTIVE ? (
        <StatusBadge table="master" state="INACTIVE" />
      ) : null}
      <span className="ms-auto flex gap-2">
        {access.update ? (
          <Button
            onClick={() => setOpen({ category })}
            data-testid={`category-edit-${category.id}`}
          >
            {t('rename')}
          </Button>
        ) : null}
        {access.archive ? (
          <Button
            onClick={() => setArchiving(category)}
            data-testid={`category-archive-${category.id}`}
          >
            {t('archive.action')}
          </Button>
        ) : null}
      </span>
    </div>
  );

  let content;
  if (categories.data === undefined && categories.isError) {
    const { code, request_id } = screenProblem(categories.error);
    content = (
      <MainQueryState error={categories.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => categories.refetch()}
        />
      </MainQueryState>
    );
  } else if (categories.data === undefined) {
    content = <Skeleton shape="row" count={3} />;
  } else if (rows.length === 0) {
    content = <p className="text-sm text-muted-foreground">{t('empty')}</p>;
  } else {
    content = (
      <ReorderList
        items={rows}
        getId={(category) => category.id}
        renderItem={renderItem}
        onSave={(ids) => run(() => reorder.mutateAsync(ids), t('toast.reordered'))}
        saving={reorder.isPending}
        readOnly={!access.update}
        label={t('label')}
        testId="categories-order"
      />
    );
  }

  return (
    <section
      className="grid content-start gap-3"
      data-testid="category-panel"
      aria-labelledby={headingId}
    >
      <div className="flex flex-wrap items-center gap-3">
        <h2 id={headingId} className="me-auto text-lg font-semibold">
          {t('title')}
        </h2>
        {access.create ? (
          <Button onClick={() => setOpen({})} data-testid="category-new">
            {t('new')}
          </Button>
        ) : null}
      </div>
      {alert === null ? null : <Alert problem={alert} />}
      {content}
      {open === null ? null : (
        <ServiceCategoryDialog
          {...(open.category === undefined ? {} : { category: open.category })}
          onClose={() => setOpen(null)}
          onReload={async () => {
            const fresh = (await categories.refetch({ throwOnError: true })).data ?? [];
            const stored = fresh.find((category) => category.id === open.category?.id);
            // Gone from the list meanwhile (archived): nothing is left to edit.
            if (stored === undefined || stored.archived_at !== null) setOpen(null);
            return stored;
          }}
        />
      )}
      <ConfirmDialog
        open={archiving !== null}
        title={t('archive.title')}
        consequence={archiving === null ? '' : t('archive.confirm', { name: name(archiving) })}
        confirmLabel={t('archive.action')}
        destructive
        onConfirm={confirmArchive}
        onCancel={() => setArchiving(null)}
      />
    </section>
  );
}
