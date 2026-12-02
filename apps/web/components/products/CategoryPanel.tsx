'use client';

import { TriangleAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { z } from 'zod';

import type { Locale } from '@point/i18n';
import {
  ErrorCode,
  type Problem,
  type ProductCategory,
  ProductCategoryStatus,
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
  Switch,
  toast,
} from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { screenProblem } from '../../lib/pos/problem';
import type { ProductAccess } from '../../lib/products/access';
import {
  useArchiveCategory,
  useManagedCategories,
  useReorderCategories,
  useRestoreCategory,
} from '../../lib/products/queries';
import { MainQueryState } from '../../lib/session/main-query-state';
import { ReorderList } from '../settings/ReorderList';
import { CategoryDialog } from './CategoryDialog';

// The category panel of Stock › Products (add-product-catalogue spec "The products screen and its category
// panel" · AD-SET-04 · PC2 ★ · design D11a): the non-archived categories in `sort_order` as the shared reorder
// list — name in the UI language, `product_count`, the muted badge of an INACTIVE one, Rename (the dialog
// holds the Status) and Archive — and one "Save order" that sends every non-archived id (the INACTIVE ones
// too, so the set is exact). "Show archived" adds the archived categories below with Restore. Add, Rename,
// Archive, Restore and the order controls only with the code at company scope (AD-PERM-02). 409
// `category_in_use` shows the count of products still in the category.

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };
const refusalOf = (error: unknown): Refusal =>
  error instanceof ApiProblem ? error.problem : NO_ANSWER;

const inUseContext = z.object({ count: z.number() });

/** A refusal as the panel shows it: `category_in_use` with its count, any other as the form alert. */
function Alert({ problem }: Readonly<{ problem: Problem | Refusal }>) {
  const t = useTranslations('product_categories');
  const context = inUseContext.safeParse('context' in problem ? problem.context : undefined);
  if (problem.code === ErrorCode.CATEGORY_IN_USE && context.success) {
    return (
      <div
        role="alert"
        data-testid="category-alert"
        className="flex gap-2 rounded-md border border-destructive p-3 text-sm text-destructive"
      >
        <TriangleAlert aria-hidden className="size-5 shrink-0" />
        <p>{t('archive.inUse', { count: context.data.count })}</p>
      </div>
    );
  }
  return <FormAlert problem={problem} data-testid="category-alert" />;
}

export function CategoryPanel({ access }: Readonly<{ access: ProductAccess }>) {
  const t = useTranslations('product_categories');
  const locale = useLocale() as Locale;
  const switchLabel = useId();
  const [archived, setArchived] = useState(false);
  const [open, setOpen] = useState<{ readonly category?: ProductCategory } | null>(null);
  const [archiving, setArchiving] = useState<ProductCategory | null>(null);
  const [alert, setAlert] = useState<Problem | Refusal | null>(null);
  const categories = useManagedCategories(archived);
  const reorder = useReorderCategories();
  const archive = useArchiveCategory();
  const restore = useRestoreCategory();

  const rows = categories.data ?? [];
  const live = rows.filter((category) => category.archived_at === null);
  const gone = rows.filter((category) => category.archived_at !== null);
  const name = (category: ProductCategory) => localized(category, 'name', locale);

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

  const renderItem = (category: ProductCategory) => (
    <div className="flex flex-wrap items-center gap-2">
      <span className="font-semibold" data-testid={`category-row-${category.id}`}>
        <DataText>{name(category)}</DataText>
      </span>
      <span className="text-sm text-muted-foreground" data-testid={`category-count-${category.id}`}>
        {t('list.productCount', { count: category.product_count })}
      </span>
      {category.status === ProductCategoryStatus.INACTIVE ? (
        <StatusBadge table="master" state="INACTIVE" />
      ) : null}
      <span className="ms-auto flex gap-2">
        {access.update ? (
          <Button
            onClick={() => setOpen({ category })}
            data-testid={`category-edit-${category.id}`}
          >
            {t('list.rename')}
          </Button>
        ) : null}
        {access.archive ? (
          <Button
            onClick={() => setArchiving(category)}
            data-testid={`category-archive-${category.id}`}
          >
            {t('list.archive')}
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
  } else if (live.length === 0 && gone.length === 0) {
    content = <p className="text-sm text-muted-foreground">{t('list.empty')}</p>;
  } else {
    content = (
      <>
        <ReorderList
          items={live}
          getId={(category) => category.id}
          renderItem={renderItem}
          onSave={(ids) => run(() => reorder.mutateAsync(ids), t('toast.reordered'))}
          saving={reorder.isPending}
          readOnly={!access.update}
          label={t('list.label')}
          testId="categories-order"
        />
        {gone.length === 0 ? null : (
          <section className="grid gap-2" data-testid="categories-archived-list">
            <h3 className="text-sm font-semibold text-muted-foreground">
              {t('list.archivedHeading')}
            </h3>
            <ul className="grid gap-2">
              {gone.map((category) => (
                <li
                  key={category.id}
                  className="flex flex-wrap items-center gap-2 rounded-md border border-border p-2 text-muted-foreground"
                >
                  <span data-testid={`category-row-${category.id}`}>
                    <DataText>{name(category)}</DataText>
                  </span>
                  {access.archive ? (
                    <Button
                      className="ms-auto"
                      onClick={() =>
                        void run(() => restore.mutateAsync(category.id), t('toast.restored'))
                      }
                      data-testid={`category-restore-${category.id}`}
                    >
                      {t('list.restore')}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        )}
      </>
    );
  }

  return (
    <section className="grid gap-3" data-testid="category-panel" aria-labelledby={switchLabel}>
      <div className="flex flex-wrap items-center gap-3">
        <h2 id={switchLabel} className="me-auto text-lg font-semibold">
          {t('list.title')}
        </h2>
        <span className="flex items-center gap-2">
          <Switch
            checked={archived}
            onChange={setArchived}
            aria-label={t('list.showArchived')}
            data-testid="categories-archived"
          />
          <span className="text-sm">{t('list.showArchived')}</span>
        </span>
        {access.create ? (
          <Button onClick={() => setOpen({})} data-testid="category-new">
            {t('list.new')}
          </Button>
        ) : null}
      </div>
      {alert === null ? null : <Alert problem={alert} />}
      {content}
      {open === null ? null : (
        <CategoryDialog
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
