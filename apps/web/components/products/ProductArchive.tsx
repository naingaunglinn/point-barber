'use client';

import { TriangleAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { type ReactNode, useState } from 'react';

import type { Locale } from '@point/i18n';
import { ErrorCode, type Problem, type Product, localized } from '@point/shared';
import { type Action, ConfirmDialog, FormAlert, toast } from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import {
  type ArchiveRefusal,
  archiveRefusalOf,
  remainingPieces,
} from '../../lib/products/archive-context';
import { useProductAccess } from '../../lib/products/access';
import { useArchiveProduct, useRestoreProduct } from '../../lib/products/queries';
import { useMe } from '../../lib/session/use-me';
import { quantityText } from '../../lib/stock/format';

// Archive and Restore of the product page (add-product-catalogue spec "The product page …" · AD-STK-01 ·
// AD-CONF-02 · AD-TOAST-01 · AD-LAY-05 · design D6 · D11b): only with company-scope `product.delete`. Archive —
// destructive, so the header puts it behind the ⋮ — asks in a confirm dialog naming the product. A 409
// `product_has_stock` closes the dialog and shows "Move or adjust the remaining N pcs first." with one row per
// branch (`Point 3.0 · 3 pcs`) and the quantity in transit; a 409 `product_in_open_documents` names the open
// documents by kind with their counts. Restore of an archived product is a visible secondary button; a 409
// `already_exists` (the name or the SKU was taken since) or 422 `category_inactive` shows at the top.

export interface ProductArchive {
  readonly actions: readonly Action[];
  /** The confirm dialog. */
  readonly dialog: ReactNode;
  /** A refusal, for the top of the page. */
  readonly alert: ReactNode;
}

type Refusal = Pick<Problem, 'code' | 'request_id'> & { readonly context?: unknown };

function refusalOf(error: unknown): Refusal {
  return error instanceof ApiProblem ? error.problem : { code: 'unknown', request_id: '' };
}

function Box({ children, testId }: Readonly<{ children: ReactNode; testId: string }>) {
  return (
    <div
      role="alert"
      data-testid={testId}
      className="flex gap-2 rounded-md border border-destructive p-3 text-sm text-destructive"
    >
      <TriangleAlert aria-hidden className="size-5 shrink-0" />
      <div className="flex flex-col gap-1">{children}</div>
    </div>
  );
}

function ArchiveAlert({ refusal }: Readonly<{ refusal: ArchiveRefusal }>) {
  const t = useTranslations('products.archive');
  const tError = useTranslations('error');
  const locale = useLocale() as Locale;
  const me = useMe().data;
  if (refusal.kind === 'documents') {
    return (
      <Box testId="product-archive-documents">
        <p>{t('openDocuments', refusal.context)}</p>
      </Box>
    );
  }
  const { branches, in_transit_quantity: inTransit } = refusal.context;
  const remaining = remainingPieces(refusal.context);
  const branchName = (id: string) => {
    const branch = me?.branches_in_scope.find((item) => item.id === id);
    return branch === undefined ? id : localized(branch, 'name', locale);
  };
  return (
    <Box testId="product-archive-stock">
      <p>{remaining > 0 ? t('hasStock', { quantity: remaining }) : tError('product_has_stock')}</p>
      <ul className="grid gap-0.5">
        {branches.map((row) => (
          <li key={row.branch_id} className="tabular-nums">
            {t('branchRow', {
              branch: branchName(row.branch_id),
              quantity: quantityText(row.quantity),
            })}
          </li>
        ))}
        {inTransit > 0 ? (
          <li className="tabular-nums">{t('inTransit', { quantity: inTransit })}</li>
        ) : null}
      </ul>
    </Box>
  );
}

export function useProductArchive(product: Product): ProductArchive {
  const t = useTranslations('products');
  const locale = useLocale() as Locale;
  const access = useProductAccess();
  const archive = useArchiveProduct(product.id);
  const restore = useRestoreProduct(product.id);
  const [asking, setAsking] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const archived = product.archived_at !== null;

  const confirm = async () => {
    setAsking(false);
    setRefusal(null);
    try {
      await archive.mutateAsync();
      toast.success(t('toast.archived'));
    } catch (error) {
      setRefusal(refusalOf(error));
    }
  };

  const actions: readonly Action[] = [
    {
      label: t('archive.action'),
      allowed: access.archive && !archived,
      destructive: true,
      testId: 'product-archive',
      onPress: () => setAsking(true),
    },
    {
      label: t('restore.action'),
      allowed: access.archive && archived,
      testId: 'product-restore',
      onPress: async () => {
        setRefusal(null);
        try {
          await restore.mutateAsync();
          toast.success(t('toast.restored'));
        } catch (error) {
          setRefusal(refusalOf(error));
        }
      },
    },
  ];

  let alert: ReactNode = null;
  if (refusal !== null) {
    const known = archiveRefusalOf(refusal);
    if (known !== null) alert = <ArchiveAlert refusal={known} />;
    else if (refusal.code === ErrorCode.CATEGORY_INACTIVE)
      alert = (
        <Box testId="product-restore-alert">
          <p>{t('field.categoryInactive')}</p>
        </Box>
      );
    else alert = <FormAlert problem={refusal} data-testid="product-action-alert" />;
  }

  return {
    actions,
    alert,
    dialog: (
      <ConfirmDialog
        open={asking}
        title={t('archive.title')}
        consequence={t('archive.confirm', { name: localized(product, 'name', locale) })}
        confirmLabel={t('archive.action')}
        destructive
        onConfirm={confirm}
        onCancel={() => setAsking(false)}
      />
    ),
  };
}
