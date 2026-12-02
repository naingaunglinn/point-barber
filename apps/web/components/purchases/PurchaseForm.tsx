'use client';

import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';

import { type Problem, type Purchase, ErrorCode, PurchaseLimits, todayMmt } from '@point/shared';
import {
  Button,
  ChoiceGroup,
  DateInput,
  Dialog,
  type FieldError,
  FormAlert,
  FormField,
  TextInput,
  toast,
  useNow,
  useUnsavedChanges,
} from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { usePurchaseFormatters } from '../../lib/purchases/format';
import { useBranch } from '../../lib/session/branch';
import { useGrantsMe } from '../../lib/session/grants';
import {
  useCreatePurchase,
  useReplaceItems,
  useSupplierPicker,
  useUpdatePurchase,
} from '../../lib/purchases/queries';
import { usePurchaseAccess } from '../../lib/purchases/access';
import {
  type FormErrors,
  type LineErrors,
  type LineValues,
  type PurchaseFormValues,
  branchTotalsOf,
  createBodyOf,
  emptyValues,
  grandTotalOf,
  hasErrors,
  headerChanges,
  headerOf,
  itemsOf,
  linesChanged,
  mergeLine,
  purchasedAtOf,
  validate,
  valuesOfPurchase,
} from '../../lib/purchases/form-values';
import { ProductPicker } from '../stock/ProductPicker';
import { PurchaseLineRow } from './PurchaseLineRow';

// The draft form (add-purchases spec "The purchase form" · design D11 · PU1 ★ · PU3 ★ · AD-STK-03 · AD-FORM-01 /
// 04 / 08 / 13 · task 7.3): the supplier (optional, from P6.SUP.02, with the hint), the invoice reference, the
// purchase date as a date only, the notes and the lines, with every line total and the totals per branch as
// typed. Save is refused while a quantity or a cost is empty. A new draft is one POST; an existing one is the
// header PATCH (changed members only) and then the PUT of its lines by id, each with the `updated_at` the
// previous answer gave. A 409 `conflict` offers Reload; `duplicate_line` lands on its line, `supplier_inactive`
// and `date_in_future` at their fields, any other refusal in the alert at the top (AD-FORM-04). A saved
// `previous_month_pnl` warning is said in the toast. Leaving with unsaved edits asks through the shared guard.

const ACTION_BAR =
  'sticky bottom-[calc(--spacing(14)+1px+env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center gap-2 border-t border-border bg-background py-3 md:bottom-0 md:justify-end';

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };

/** What a refusal puts at fields. */
interface ServerErrors {
  readonly alert?: Refusal;
  readonly conflict?: boolean;
  readonly supplier?: FieldError;
  readonly date?: FieldError;
  readonly invoice?: FieldError;
  readonly notes?: FieldError;
  readonly byLine: Readonly<Record<string, LineErrors>>;
}
const NO_ERRORS: ServerErrors = { byLine: {} };

const fieldError = (error: FieldError | undefined) => (error === undefined ? {} : { error });

/** The `LineErrors` member of an `items[n].<member>` field of the API's `errors[]`. */
const LINE_MEMBER: Readonly<Record<string, keyof LineErrors>> = {
  branch_id: 'branch',
  product_id: 'product',
  quantity: 'quantity',
  unit_cost_amount: 'unitCost',
};

function serverErrorsOf(problem: Problem, values: PurchaseFormValues): ServerErrors {
  const sent = values.lines.filter((line) => itemsOf([line]).length === 1);
  const byLine: Record<string, LineErrors> = {};
  const header: { -readonly [K in 'invoice' | 'notes' | 'supplier' | 'date']?: FieldError } = {};
  const extra = problem as Problem & {
    readonly context?: Readonly<Record<string, unknown>>;
    readonly errors?: readonly { readonly field: string; readonly code: string }[];
  };
  for (const item of extra.errors ?? []) {
    const match = /^items\[(\d+)\]\.(\w+)$/.exec(item.field);
    const line = match === null ? undefined : sent[Number(match[1])];
    const member = match === null ? undefined : LINE_MEMBER[match[2] ?? ''];
    if (line !== undefined && member !== undefined) {
      byLine[line.key] = { ...byLine[line.key], [member]: { code: item.code } };
    } else if (item.field === 'invoice_reference') header.invoice = { code: item.code };
    else if (item.field === 'notes') header.notes = { code: item.code };
    else if (item.field === 'supplier_id') header.supplier = { code: item.code };
    else if (item.field === 'purchased_at') header.date = { code: item.code };
  }
  if (problem.code === ErrorCode.DUPLICATE_LINE) {
    const { branch_id, product_id } = extra.context ?? {};
    for (const line of values.lines) {
      if (line.branchId === branch_id && line.product?.id === product_id) {
        byLine[line.key] = { ...byLine[line.key], product: { code: problem.code } };
      }
    }
  }
  const placed =
    Object.keys(byLine).length > 0 ||
    Object.keys(header).length > 0 ||
    problem.code === ErrorCode.SUPPLIER_INACTIVE ||
    problem.code === ErrorCode.DATE_IN_FUTURE;
  return {
    byLine,
    ...header,
    ...(problem.code === ErrorCode.SUPPLIER_INACTIVE ? { supplier: { code: problem.code } } : {}),
    ...(problem.code === ErrorCode.DATE_IN_FUTURE ? { date: { code: problem.code } } : {}),
    ...(problem.code === ErrorCode.CONFLICT ? { conflict: true } : {}),
    ...(placed ? {} : { alert: problem }),
  };
}

export interface PurchaseFormProps {
  /** A stored draft; absent = a new purchase. */
  readonly purchase?: Purchase;
  readonly onSaved: (purchase: Purchase) => void;
  /** *Cancel* of a new purchase (back to the list). */
  readonly onCancel?: () => void;
  /** *Reload* of the conflict alert: the page loads the draft again. */
  readonly onReload?: () => void;
  /** More buttons of the action bar (the page's Send, Post and Cancel); `dirty` = edits not saved yet. */
  readonly renderActions?: (state: { readonly dirty: boolean }) => ReactNode;
}

export function PurchaseForm({
  purchase,
  onSaved,
  onCancel,
  onReload,
  renderActions,
}: PurchaseFormProps) {
  const t = useTranslations('purchases');
  const tStock = useTranslations('stock');
  const tCommon = useTranslations('common.action');
  const tError = useTranslations('error');
  const tWarning = useTranslations('warning');
  const now = useNow();
  const today = todayMmt(now);
  const access = usePurchaseAccess();
  const { branchId: switcherBranch } = useBranch();
  const me = useGrantsMe();
  const words = usePurchaseFormatters(me.branches_in_scope);
  const suppliers = useSupplierPicker();
  const create = useCreatePurchase();
  const update = useUpdatePurchase();
  const replace = useReplaceItems();

  const initial = purchase === undefined ? emptyValues(today) : valuesOfPurchase(purchase);
  const [base, setBase] = useState({ values: initial, updatedAt: purchase?.updated_at ?? '' });
  const [values, setValues] = useState<PurchaseFormValues>(initial);
  const [attempted, setAttempted] = useState(false);
  const [server, setServer] = useState<ServerErrors>(NO_ERRORS);
  const [choosing, setChoosing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const date = () => purchasedAtOf(values.date ?? today, today, now);
  const dirty =
    headerChanges(base.values, values, date) !== null || linesChanged(base.values, values);
  // Leaving with unsaved edits — Cancel, a link, Back, closing the tab — asks through the one shared guard.
  useUnsavedChanges(dirty);

  const errors: FormErrors = attempted ? validate(values, today) : { byLine: {} };
  const totals = branchTotalsOf(values.lines);
  const patch = (change: Partial<PurchaseFormValues>) =>
    setValues((current) => ({ ...current, ...change }));
  const patchLine = (key: string, change: Partial<LineValues>) =>
    setValues((current) => ({
      ...current,
      lines: current.lines.map((line) => (line.key === key ? { ...line, ...change } : line)),
    }));
  const defaultBranch = (): string => {
    const last = values.lines.at(-1)?.branchId;
    if (last !== undefined && last !== '') return last;
    const wanted = access.createBranches.find((branch) => branch.id === switcherBranch);
    return (wanted ?? access.createBranches[0])?.id ?? '';
  };
  const addLine = () =>
    patch({
      lines: [
        ...values.lines,
        {
          key: crypto.randomUUID(),
          id: null,
          branchId: defaultBranch(),
          product: null,
          quantity: '',
          unitCost: null,
        },
      ],
    });

  const save = async () => {
    setAttempted(true);
    setServer(NO_ERRORS);
    if (hasErrors(validate(values, today)) || values.date === null) return;
    setSaving(true);
    try {
      let saved: Purchase;
      if (purchase === undefined) {
        saved = await create.mutateAsync(createBodyOf(values, date()));
      } else {
        saved = purchase;
        let updatedAt = base.updatedAt;
        const header = headerChanges(base.values, values, date);
        if (header !== null) {
          saved = await update.mutateAsync({
            id: purchase.id,
            body: { ...header, expected_updated_at: updatedAt },
          });
          updatedAt = saved.updated_at;
          // The header is stored: a retry of the lines after a refusal sends the lines only.
          setBase({
            values: { ...base.values, ...headerOf(values) },
            updatedAt,
          });
        }
        if (linesChanged(base.values, values)) {
          saved = await replace.mutateAsync({
            id: purchase.id,
            body: { items: itemsOf(values.lines), expected_updated_at: updatedAt },
          });
        }
      }
      const after = valuesOfPurchase(saved);
      setBase({ values: after, updatedAt: saved.updated_at });
      setValues(after);
      setAttempted(false);
      const early = saved.warnings.some((warning) => warning.code === 'previous_month_pnl');
      toast.success(
        early ? `${t('toast.saved')} ${tWarning('previous_month_pnl')}` : t('toast.saved'),
      );
      onSaved(saved);
    } catch (error) {
      setServer(
        error instanceof ApiProblem
          ? serverErrorsOf(error.problem, values)
          : { ...NO_ERRORS, alert: NO_ANSWER },
      );
    } finally {
      setSaving(false);
    }
  };

  const supplierOptions = [
    { value: '', label: t('form.supplierNone') },
    ...(suppliers.data ?? []).map((supplier) => ({ value: supplier.id, label: supplier.name })),
    ...(purchase?.supplier != null &&
    !(suppliers.data ?? []).some((s) => s.id === purchase.supplier?.id)
      ? [{ value: purchase.supplier.id, label: purchase.supplier.name }]
      : []),
  ];
  const picking = values.lines.find((line) => line.key === choosing);

  return (
    <form
      noValidate
      className="mx-auto grid w-full max-w-[960px] gap-6"
      data-testid="purchase-form"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {server.alert === undefined ? null : (
        <FormAlert problem={server.alert} data-testid="purchase-alert" />
      )}
      {server.conflict === true ? (
        <div
          role="alert"
          data-testid="purchase-conflict"
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive p-3 text-sm text-destructive"
        >
          <p>{tError('conflict')}</p>
          {onReload === undefined ? null : <Button onClick={onReload}>{t('form.reload')}</Button>}
        </div>
      ) : null}
      <ChoiceGroup
        label={t('form.supplier')}
        value={values.supplierId ?? ''}
        onChange={(id) => patch({ supplierId: id === '' ? null : id })}
        options={supplierOptions}
        {...fieldError(server.supplier)}
        data-testid="purchase-supplier"
      />
      <p className="-mt-4 text-sm text-muted-foreground">{t('form.supplierHint')}</p>
      <FormField label={t('form.invoice')} {...fieldError(server.invoice)}>
        {(control) => (
          <TextInput
            {...control}
            value={values.invoice}
            onChange={(invoice) => patch({ invoice })}
            maxLength={PurchaseLimits.INVOICE_MAX}
            data-testid="purchase-invoice"
          />
        )}
      </FormField>
      <FormField label={t('form.date')} required {...fieldError(errors.date ?? server.date)}>
        {(control) => (
          <DateInput
            {...control}
            value={values.date}
            onChange={(next) => patch({ date: next })}
            max={today}
          />
        )}
      </FormField>
      <FormField label={t('form.notes')} {...fieldError(server.notes)}>
        {(control) => (
          <TextInput
            {...control}
            value={values.notes}
            onChange={(notes) => patch({ notes })}
            multiline
            maxLength={PurchaseLimits.NOTES_MAX}
            data-testid="purchase-notes"
          />
        )}
      </FormField>
      <section className="grid gap-3" aria-labelledby="purchase-lines-title">
        <h2 id="purchase-lines-title" className="text-lg font-semibold">
          {t('form.lines')}
        </h2>
        {errors.lines === undefined ? null : (
          <p role="alert" className="text-sm text-destructive" data-testid="purchase-lines-error">
            {tError('required')}
          </p>
        )}
        <ul className="grid gap-3">
          {values.lines.map((line, index) => (
            <PurchaseLineRow
              key={line.key}
              line={line}
              index={index}
              branches={access.createBranches}
              errors={mergeLine(errors.byLine[line.key], server.byLine[line.key])}
              onChange={(change) => patchLine(line.key, change)}
              onChoose={() => setChoosing(line.key)}
              onRemove={() =>
                patch({ lines: values.lines.filter((other) => other.key !== line.key) })
              }
            />
          ))}
        </ul>
        <div>
          <Button onClick={addLine} data-testid="purchase-add-line">
            {t('form.addLine')}
          </Button>
        </div>
        {totals.length === 0 ? null : (
          <div className="grid gap-1 rounded-md bg-muted p-3 text-sm" data-testid="purchase-totals">
            {totals.map((total) => (
              <p key={total.branchId} data-testid={`purchase-total-${total.branchId}`}>
                {t('form.branchTotal', {
                  branch: words.branchName(total.branchId) ?? '',
                  lines: total.lines,
                  quantity: total.quantity,
                  amount: words.money(total.amount),
                })}
              </p>
            ))}
            <p className="font-semibold" data-testid="purchase-total">
              {t('post.total', { amount: words.money(grandTotalOf(totals)) })}
            </p>
          </div>
        )}
      </section>
      <div className={ACTION_BAR}>
        {onCancel === undefined ? null : <Button onClick={onCancel}>{tCommon('cancel')}</Button>}
        {renderActions?.({ dirty })}
        <Button type="submit" variant="primary" loading={saving} data-testid="purchase-save">
          {t('form.save')}
        </Button>
      </div>
      {picking === undefined ? null : (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setChoosing(null);
          }}
          title={tStock('picker.title')}
        >
          <ProductPicker
            branchId={picking.branchId}
            purpose="purchase"
            {...(picking.product === null ? {} : { selectedId: picking.product.id })}
            onPick={(product) => {
              patchLine(picking.key, {
                product: {
                  id: product.id,
                  name_mm: product.name_mm,
                  name_en: product.name_en ?? null,
                  sku: product.sku ?? null,
                },
              });
              setChoosing(null);
            }}
          />
        </Dialog>
      )}
    </form>
  );
}
