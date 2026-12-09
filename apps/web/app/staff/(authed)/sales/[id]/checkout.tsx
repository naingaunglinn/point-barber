'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import {
  type E164,
  type PaymentMethodDto,
  type RequestLookupDto,
  type SaleDto,
  type VisitDto,
  moneyFromWire,
  moneyToWire,
} from '@point/shared';
import { FormAlert, toast } from '@point/ui';

import { CancelSale } from '../../../../../components/pos/CancelSale';
import { CommissionEstimateLine } from '../../../../../components/pos/CommissionEstimateLine';
import { CheckoutSummary } from '../../../../../components/pos/CheckoutSummary';
import { type CustomerLookupState, FinishStep } from '../../../../../components/pos/FinishStep';
import { MoneyStatus } from '../../../../../components/pos/MoneyStatus';
import { useLateEntryStep } from '../../../../../components/pos/LateEntryStep';
import { PaymentButtons } from '../../../../../components/pos/PaymentButtons';
import { PaymentList } from '../../../../../components/pos/PaymentList';
import { PaymentSheet, type PaymentSubmit } from '../../../../../components/pos/PaymentSheet';
import { SavedCheck } from '../../../../../components/pos/SavedCheck';
import { VisitActions } from '../../../../../components/pos/VisitActions';
import { checkoutMoney } from '../../../../../components/pos/checkout-money';
import { useSavedSubmit } from '../../../../../components/pos/use-saved-submit';
import { api, apiWithMeta } from '../../../../../lib/api/client';
import { type ScreenProblem, screenProblem } from '../../../../../lib/pos/problem';
import {
  lookupCustomer,
  lookupRequest,
  usePaymentMethods,
  useStore,
} from '../../../../../lib/pos/queries';
import { useAction } from '../../../../../lib/pos/use-action';
import { stockKeys } from '../../../../../lib/stock/stock.keys';
import { SaleLinesEditor } from './in-progress';

// The checkout of a COMPLETED visit (AD-POS-07 / 08 / 12 · D-PAY-01 / 02 / 05 · D-VIS-06 ·
// add-walkin-visit-checkout groups 12 – 13): the total and its breakdown, the lines (a service added now
// needs "Why was this added?"), the payments with void, then — while money remains — Cash (the whole
// remaining amount at once), KBZPay (the reference sheet) and Split; below them the Finish step, its button
// in the sticky bottom bar, disabled with its reason until the money is right. A payment carries one
// Idempotency-Key per tap, kept across its retries; a replay reads "Already saved"; a refusal reloads the
// sale.
// A sale without a visit (a product-only sale — add-product-lines task 7.4) has this same checkout, with no
// visit: no late-entry times, its lines are products only (`openProducts` opens the picker on arrival),
// Finish is shown from the first line (it stays disabled with its reason until the money is right — FINISH
// of such a sale needs a line and the full payment) and the kebab holds *Cancel sale* instead of "Mark
// incomplete". After FINISH the stock the sale took out of the shelf is read again (the product picker).

interface PaymentBody {
  readonly payment_method_id: string;
  readonly amount: number;
  readonly external_reference?: string;
  readonly collected_by_employee_id?: string;
  readonly received_at?: string;
}

export function Checkout({
  sale,
  visit,
  onFinished,
  openProducts = false,
}: {
  readonly sale: SaleDto;
  readonly visit?: VisitDto;
  readonly onFinished: () => void;
  readonly openProducts?: boolean;
}) {
  const t = useTranslations('pos.saved');
  const store = useStore();
  const client = useQueryClient();
  const methods = usePaymentMethods();
  // Void and incomplete share one action and the alert at the top; FINISH has its own, shown by the
  // Finish step on its fields or above its button — never twice.
  const action = useAction(() => store.reloadSale(sale.id));
  const finishing = useAction(() => store.reloadSale(sale.id));
  // A collector change of a payment line (P4.PAY.04): its refusal reads under the line, not at the top.
  const collecting = useAction(() => store.reloadSale(sale.id));
  // A FINISH refusal speaks of the payments it was refused on (`amount_mismatch`, `change_too_large`):
  // once the live payments change — a void or a payment here, or another device's, reloaded — it no
  // longer holds and is cleared, so it is not shown above an enabled Finish. Not keyed on the total:
  // after `total_changed` the reload brings the new total and the refusal stays.
  const livePayments = sale.payments
    .filter((payment) => payment.voided_at === null)
    .map((payment) => `${payment.id}:${payment.effective_payment_method.id}`)
    .join();
  const clearFinishing = finishing.clear;
  useEffect(() => {
    clearFinishing();
  }, [livePayments, clearFinishing]);
  const [sheet, setSheet] = useState<{ readonly method?: PaymentMethodDto } | null>(null);
  const [payProblem, setPayProblem] = useState<ScreenProblem | null>(null);
  const [lookup, setLookup] = useState<CustomerLookupState>({ kind: 'none' });
  const body = useRef<PaymentBody | null>(null);
  // A late entry sends its received time with each payment (each part of a split the same) and its
  // finish time with FINISH (add-late-entry task 4.5).
  const receivedAt = useLateEntryStep(visit, 'received_at', payProblem);
  const finishedAt = useLateEntryStep(visit, 'finished_at', finishing.problem);

  const pay = useSavedSubmit<{ data: SaleDto; replayed: boolean }, RequestLookupDto>({
    send: (key) =>
      apiWithMeta<SaleDto>(`/sales/${sale.id}/payments`, {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: body.current,
      }),
    lookup: lookupRequest,
    onSent: ({ data, replayed }) => {
      store.sale(data);
      setSheet(null);
      if (replayed) toast.success(t('already'));
    },
    onFound: () => {
      void store.reloadSale(sale.id);
      setSheet(null);
      toast.success(t('already'));
    },
    // A refusal may come from a sale that changed elsewhere (another device paid or voided): the screen
    // shows it and loads the sale again.
    onRefused: (error) => {
      setPayProblem(screenProblem(error));
      void store.reloadSale(sale.id);
    },
  });

  const submit = (payment: PaymentBody) => {
    const time = receivedAt.take();
    if (time === null) return undefined;
    body.current = { ...payment, ...time };
    setPayProblem(null);
    return pay.submit();
  };
  const fromSheet = (payment: PaymentSubmit) =>
    submit({
      payment_method_id: payment.payment_method_id,
      amount: moneyToWire(payment.amount),
      ...(payment.external_reference === undefined
        ? {}
        : { external_reference: payment.external_reference }),
      ...(payment.collected_by_employee_id === undefined
        ? {}
        : { collected_by_employee_id: payment.collected_by_employee_id }),
    });

  const active = methods.data ?? [];
  // A sale with a visit shows Finish once the API says so; one without shows it from its first line, so the
  // button and its reason are there while money is missing (AD-POS-08).
  const showFinish =
    visit === undefined
      ? sale.actions.take_payment && sale.items.some((item) => item.removed_at === null)
      : sale.actions.finish;
  const money = checkoutMoney(sale, active);
  const paying = pay.state === 'sending' || pay.state === 'checking';

  const onPhone = (phone: E164 | null) => {
    if (phone === null) {
      setLookup({ kind: 'none' });
      return;
    }
    setLookup({ kind: 'loading' });
    lookupCustomer(phone).then(
      (found) =>
        setLookup(
          found.customer !== null
            ? { kind: 'existing', customer: found.customer }
            : found.archived === true
              ? { kind: 'archived' }
              : { kind: 'new' },
        ),
      // No answer (or a refusal): Finish is not held back, the Name is offered (FinishStep).
      () => setLookup({ kind: 'failed' }),
    );
  };

  return (
    <div className="grid gap-4" data-testid="checkout">
      <CheckoutSummary sale={sale} />
      <SaleLinesEditor
        sale={sale}
        openProducts={openProducts}
        {...(visit === undefined ? {} : { visit })}
      />
      {/* Section 5 of AD-POS-07 — the performer's estimate, after the total and before the payment. */}
      <CommissionEstimateLine sale={sale} />
      {action.problem !== null && <FormAlert problem={action.problem} />}
      <PaymentList
        saleId={sale.id}
        payments={sale.payments}
        methods={active}
        canVoid={sale.actions.take_payment}
        onVoid={(paymentId, reason) =>
          action.run(
            () => api<SaleDto>(`/payments/${paymentId}/void`, { method: 'POST', body: { reason } }),
            store.sale,
          )
        }
        onChangeCollector={(paymentId, employeeId) =>
          collecting.run(
            () =>
              api<SaleDto>(`/payments/${paymentId}`, {
                method: 'PATCH',
                body: { collected_by_employee_id: employeeId },
              }),
            store.sale,
          )
        }
        collectorPending={collecting.pending}
        collectorProblem={collecting.problem}
      />
      {/* Always mounted while the sale is open: "Remaining to pay" while money is missing, "Change to
          return" after a non-cash over-transfer (task 12.6), announced as it changes (aria-live). */}
      <MoneyStatus money={money} />
      {sale.remaining_amount > 0 && sale.actions.take_payment && (
        <section className="grid gap-3">
          {payProblem !== null && sheet === null && <FormAlert problem={payProblem} />}
          {sheet === null && <SavedCheck state={pay.state} onRetry={pay.retry} />}
          {sheet === null && receivedAt.field}
          <PaymentButtons
            methods={active}
            remaining={moneyFromWire(sale.remaining_amount)}
            pending={paying}
            onMethod={(method) => {
              if (method.is_cash) {
                setSheet(null);
                void submit({ payment_method_id: method.id, amount: sale.remaining_amount });
              } else {
                setPayProblem(null);
                setSheet({ method });
              }
            }}
            onSplit={() => {
              setPayProblem(null);
              setSheet({});
            }}
          />
          <PaymentSheet
            saleId={sale.id}
            open={sheet !== null}
            onOpenChange={(open) => {
              if (open) return;
              setSheet(null);
              // A refusal of the sheet (a reference already used, its format …) belongs to its fields; it
              // is not carried to the top of the checkout once the sheet is closed.
              setPayProblem(null);
            }}
            methods={active}
            {...(sheet?.method === undefined ? {} : { method: sheet.method })}
            remaining={moneyFromWire(sale.remaining_amount)}
            pending={paying}
            problem={payProblem}
            onSubmit={fromSheet}
            saved={<SavedCheck state={pay.state} onRetry={pay.retry} />}
            before={receivedAt.field}
          />
        </section>
      )}
      {/* Shown from the start of the checkout: while money is missing (or a cash excess waits for its
          void) the button stays disabled with the reason under it (sales-checkout spec "Finish stays
          disabled while money is missing"). */}
      {showFinish && finishedAt.field}
      {showFinish && (
        <FinishStep
          total={moneyFromWire(sale.total_amount)}
          money={money}
          lookup={lookup}
          onPhone={onPhone}
          pending={finishing.pending}
          needsReason={sale.actions.finish_needs_reason}
          problem={finishing.problem}
          onFinish={(customer, overrideReason) => {
            const time = finishedAt.take();
            if (time === null) return Promise.resolve(false);
            return finishing.run(
              () =>
                api<SaleDto>(`/sales/${sale.id}/finish`, {
                  method: 'POST',
                  body: {
                    expected_total_amount: sale.total_amount,
                    customer,
                    ...(overrideReason === undefined ? {} : { override_reason: overrideReason }),
                    ...time,
                  },
                }),
              (finished) => {
                finishedAt.forget();
                store.sale(finished);
                void client.invalidateQueries({ queryKey: stockKeys.pickerAll });
                onFinished();
              },
            );
          }}
        />
      )}
      {visit === undefined ? (
        sale.actions.mark_incomplete && (
          <CancelSale
            pending={action.pending}
            problem={null}
            onCancel={(reason) =>
              action.run(
                () =>
                  api<SaleDto>(`/sales/${sale.id}/cancel`, { method: 'POST', body: { reason } }),
                store.sale,
              )
            }
          />
        )
      ) : (
        <VisitActions
          canComplete={false}
          canMarkIncomplete={sale.actions.mark_incomplete}
          pending={action.pending}
          problem={null}
          onComplete={() => undefined}
          onIncomplete={(reason) =>
            action.run(
              () =>
                api<VisitDto>(`/visits/${visit.id}/incomplete`, {
                  method: 'POST',
                  body: { reason },
                }),
              (next) => {
                finishedAt.forget();
                store.visit(next);
              },
            )
          }
        />
      )}
    </div>
  );
}
