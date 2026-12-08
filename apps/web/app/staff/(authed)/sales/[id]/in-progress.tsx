'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import {
  type SaleDto,
  type SaleItemDto,
  SaleItemLineType,
  type VisitDto,
  VisitStatus,
  type WarningDto,
  localized,
} from '@point/shared';
import { Button, FormAlert, toast } from '@point/ui';

import { useLateEntryStep } from '../../../../../components/pos/LateEntryStep';
import type { PriceChange } from '../../../../../components/pos/PriceOverrideDialog';
import { ProductSheet } from '../../../../../components/pos/ProductSheet';
import { SaleLines } from '../../../../../components/pos/SaleLines';
import { ServicePicker } from '../../../../../components/pos/ServicePicker';
import { VisitActions } from '../../../../../components/pos/VisitActions';
import { WarningNotes } from '../../../../../components/pos/WarningNotes';
import {
  activeProductLine,
  shelfOfNegativeStock,
} from '../../../../../components/pos/product-lines';
import { api } from '../../../../../lib/api/client';
import { useCategories, useQuote, useServices, useStore } from '../../../../../lib/pos/queries';
import { useAction } from '../../../../../lib/pos/use-action';
import { useMe } from '../../../../../lib/session/use-me';

// The lines of an OPEN sale and the visit's actions (AD-POS-04 / 05 · D-VIS-02 / 05 ·
// add-walkin-visit-checkout tasks 11.3 – 11.7): the lines with their durations, "Add service" (the picker
// priced by the quote for this branch, the performer and the visit's business date; after COMPLETE it asks
// "Why was this added?"), removal through the reason dialog, and — while the visit is STARTED — "Service
// done · Take payment" and the kebab's "Mark incomplete". Controls follow `Sale.actions`.

export function useDurations(branchId: string | undefined) {
  const services = useServices(branchId);
  return new Map((services.data ?? []).map((service) => [service.id, service.duration_range.min]));
}

// The lines of an OPEN sale, with a visit or without one (a product-only sale has none: no service picker,
// no durations — add-product-lines task 7.4). "＋ Add product" (tasks 7.1 / 7.2 · PL6 ★): a pick raises the
// quantity of the product's active line by 1 (one PATCH), otherwise adds a line of 1 (POST `line_type` 2);
// the stepper of a line sends one PATCH per step; the button waits while a request runs (AD-NET-01). A
// `negative_stock` answer is a warning toast and never blocks. `openProducts` opens the picker on arrival
// (the product-only sale that was just created).
export function SaleLinesEditor({
  sale,
  visit,
  openProducts = false,
}: {
  readonly sale: SaleDto;
  readonly visit?: VisitDto;
  readonly openProducts?: boolean;
}) {
  const t = useTranslations('pos.picker');
  const tProduct = useTranslations('pos.product');
  const locale = useLocale() as Locale;
  const me = useMe().data;
  const store = useStore();
  const withVisit = visit !== undefined;
  const services = useServices(withVisit ? sale.branch_id : undefined);
  const categories = useCategories(withVisit);
  const [picking, setPicking] = useState(false);
  const [pickingProduct, setPickingProduct] = useState(openProducts);
  const [warnings, setWarnings] = useState<readonly WarningDto[]>([]);
  const action = useAction(() => store.reloadSale(sale.id));
  const quote = useQuote({
    branchId: sale.branch_id,
    employeeId: visit?.performed_by.id,
    date: visit?.business_date,
    location: visit?.location_type,
    serviceIds: picking ? services.data?.map((service) => service.id) : undefined,
  });
  const durations = useDurations(withVisit ? sale.branch_id : undefined);
  const completed = visit?.status === VisitStatus.COMPLETED;

  // The answer of a line write: into the cache, the not-eligible note, and the stock warning as a toast.
  const stored = (next: SaleDto) => {
    store.sale(next);
    setWarnings(next.warnings);
    const shelf = shelfOfNegativeStock(next);
    if (shelf !== null) {
      const branch = me?.branches_in_scope.find((item) => item.id === next.branch_id);
      toast.warning(
        tProduct('warning.negative', {
          quantity: shelf.quantity,
          branch: branch === undefined ? '' : localized(branch, 'name', locale),
        }),
      );
    }
  };
  const setQuantity = (itemId: string, quantity: number) =>
    action.run(
      () =>
        api<SaleDto>(`/sales/${sale.id}/items/${itemId}`, { method: 'PATCH', body: { quantity } }),
      stored,
    );

  // P4.SAL.07 (add-price-override task 4.1): the answer is the sale; a refusal reads in the dialog, and a 409
  // reloads the sale (`useAction` — AD-PERF-04).
  const changePrice = (item: SaleItemDto, change: PriceChange) =>
    action.run(
      () =>
        api<SaleDto>(`/sales/${sale.id}/items/${item.id}/price`, {
          method: 'POST',
          body: change,
        }),
      store.sale,
    );

  return (
    <section className="grid gap-3">
      {action.problem !== null && <FormAlert problem={action.problem} />}
      <WarningNotes warnings={warnings} />
      <SaleLines
        items={sale.items}
        durations={durations}
        canEdit={sale.actions.edit_lines}
        busy={action.pending}
        canChangePrice={sale.actions.override_price}
        onChangePrice={changePrice}
        priceProblem={action.problem}
        onQuantity={(item, quantity) => setQuantity(item.id, quantity)}
        onRemove={(itemId, reason) =>
          action.run(
            () =>
              api<SaleDto>(`/sales/${sale.id}/items/${itemId}/remove`, {
                method: 'POST',
                body: { reason },
              }),
            store.sale,
          )
        }
      />
      {sale.actions.edit_lines && withVisit && (
        <Button onClick={() => setPicking(true)} data-testid="add-service">
          {t('title')}
        </Button>
      )}
      {sale.actions.edit_lines && (
        <Button
          loading={action.pending}
          onClick={() => setPickingProduct(true)}
          data-testid="add-product"
        >
          {tProduct('add')}
        </Button>
      )}
      {withVisit && (
        <ServicePicker
          open={picking}
          onOpenChange={setPicking}
          services={services.data}
          categories={categories.data}
          quote={quote.data}
          pending={action.pending}
          branchId={sale.branch_id}
          askReason={completed}
          onPick={(serviceId, addedReason) =>
            action.run(
              () =>
                api<SaleDto>(`/sales/${sale.id}/items`, {
                  method: 'POST',
                  body: {
                    line_type: SaleItemLineType.SERVICE,
                    service_id: serviceId,
                    ...(addedReason === undefined ? {} : { added_reason: addedReason }),
                  },
                }),
              (next) => {
                store.sale(next);
                setWarnings(next.warnings);
                setPicking(false);
              },
            )
          }
        />
      )}
      <ProductSheet
        open={pickingProduct}
        onOpenChange={setPickingProduct}
        branchId={sale.branch_id}
        onPick={(product) => {
          const line = activeProductLine(sale, product.id);
          void action
            .run(
              () =>
                line === undefined
                  ? api<SaleDto>(`/sales/${sale.id}/items`, {
                      method: 'POST',
                      body: { line_type: SaleItemLineType.PRODUCT, product_id: product.id },
                    })
                  : api<SaleDto>(`/sales/${sale.id}/items/${line.id}`, {
                      method: 'PATCH',
                      body: { quantity: line.quantity + 1 },
                    }),
              stored,
            )
            .then(() => setPickingProduct(false));
        }}
      />
    </section>
  );
}

export function InProgress({ sale, visit }: { readonly sale: SaleDto; readonly visit: VisitDto }) {
  const store = useStore();
  const action = useAction(() => store.reloadSale(sale.id));
  // A late entry sends its completed time with "Service done" (add-late-entry task 4.5).
  const completedAt = useLateEntryStep(visit, 'completed_at', action.problem);
  return (
    <div className="grid gap-4" data-testid="visit-in-progress">
      <SaleLinesEditor sale={sale} visit={visit} />
      {sale.actions.edit_lines && completedAt.field}
      <VisitActions
        canComplete={sale.actions.edit_lines}
        canMarkIncomplete={sale.actions.mark_incomplete}
        pending={action.pending}
        problem={action.problem}
        onComplete={() => {
          const time = completedAt.take();
          if (time === null) return undefined;
          return action.run(
            () => api<VisitDto>(`/visits/${visit.id}/complete`, { method: 'POST', body: time }),
            store.visit,
          );
        }}
        onIncomplete={(reason) =>
          action.run(
            () =>
              api<VisitDto>(`/visits/${visit.id}/incomplete`, {
                method: 'POST',
                body: { reason },
              }),
            (next) => {
              completedAt.forget();
              store.visit(next);
            },
          )
        }
      />
    </div>
  );
}
