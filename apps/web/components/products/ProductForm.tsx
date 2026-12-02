'use client';

import { TriangleAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import type { z } from 'zod';

import type { Locale } from '@point/i18n';
import {
  ErrorCode,
  type Mmk,
  type Problem,
  type Product,
  type ProductCategory,
  ProductLimits,
  localized,
  moneyFromWire,
  moneyToWire,
} from '@point/shared';
import {
  BilingualInput,
  Button,
  ChoiceGroup,
  FormAlert,
  FormField,
  MoneyInput,
  TextInput,
  applyProblem,
  fieldErrorOf,
  toast,
  useAppForm,
  useTextField,
  useUnsavedChanges,
} from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import {
  PRODUCT_FIELDS,
  type ProductFormValues,
  SALE,
  STATUS,
  isUnchanged,
} from '../../lib/products/form-values';

// The product form (add-product-catalogue spec "The product page creates and edits a product with the messages
// at the fields" · AD-STK-01 · AD-FORM-01 / 02 / 04 / 08 / 09 / 11 / 14 · AD-RT-02 · AD-LAY-04 · design D11b):
// the category (the ACTIVE categories — a radio group up to 7, a searchable combobox from 8), the name pair,
// the SKU, "Sold to customers" / "Shop use" as a two-option choice saved with the form, the sell price (shown
// and required only while sold), the low-stock threshold and — on edit — Status. Validated with the API's
// schema on blur and on Save; the server's `errors[]` land under their fields, 409 `already_exists` under the
// name or the SKU that was sent (the API names no field), 422 `category_inactive` under the category, 409
// `conflict` keeps the input and shows the banner with Reload. A saved form shows the toast `products.toast.*`.
// Leaving with unsaved edits asks first, through the shared guard of @point/ui (AD-FORM-08 · #89). The action
// bar sticks to the bottom (above the bottom navigation on a phone — AD-LAY-03 / 04).

const ACTION_BAR =
  'sticky bottom-[calc(--spacing(14)+1px+env(safe-area-inset-bottom))] z-10 flex items-center gap-2 border-t border-border bg-background py-3 md:bottom-0 md:justify-end';

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };
const refusalOf = (error: unknown): Refusal =>
  error instanceof ApiProblem ? error.problem : NO_ANSWER;

export interface ProductFormProps<B extends object> {
  /** The edited product; absent on create. */
  readonly product?: Product;
  readonly defaultValues: ProductFormValues;
  readonly schema: z.ZodType<B, ProductFormValues>;
  /** The ACTIVE categories. The product's own category is offered too, so an unchanged value stays valid. */
  readonly categories: readonly ProductCategory[];
  readonly save: (body: B) => Promise<Product>;
  readonly onSaved: (product: Product) => void;
  readonly onCancel: () => void;
  /**
   * Loads the product again after a 409 `conflict` (AD-RT-02); gets the form's values, of which the page
   * hands back what was typed as `typed` to the form it starts from the stored product.
   */
  readonly onReload?: (typed: ProductFormValues) => void | Promise<unknown>;
  /** Values typed before a Reload: put back over the stored ones, so the edits survive it (D11b). */
  readonly typed?: Partial<ProductFormValues>;
  /** Told whether the form holds unsaved edits. */
  readonly onDirtyChange?: (dirty: boolean) => void;
}

/** Which of the two unique members a 409 `already_exists` is about: the API's field, else what was sent. */
function takenFields(problem: Problem, body: object): readonly ('name_mm' | 'sku')[] {
  const named: ('name_mm' | 'sku')[] = [];
  for (const item of problem.errors ?? []) {
    if (item.field === 'name_mm' || item.field === 'sku') named.push(item.field);
  }
  if (named.length > 0) return named;
  const sent = (member: string) =>
    Object.entries(body).some(([key, value]) => key === member && value !== null);
  const fields: ('name_mm' | 'sku')[] = [];
  if (sent('name_mm')) fields.push('name_mm');
  if (sent('sku')) fields.push('sku');
  return fields;
}

export function ProductForm<B extends object>({
  product,
  defaultValues,
  schema,
  categories,
  save,
  onSaved,
  onCancel,
  onReload,
  typed,
  onDirtyChange,
}: ProductFormProps<B>) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const form = useAppForm<ProductFormValues, B>(schema, { defaultValues });
  const [alert, setAlert] = useState<Refusal | null>(null);
  const [conflict, setConflict] = useState(false);
  const dirty = form.formState.isDirty;
  const category = useTextField(form, 'category_id');
  const mm = useTextField(form, 'name_mm');
  const en = useTextField(form, 'name_en');
  const sku = useTextField(form, 'sku');
  const sale = useTextField(form, 'is_sellable');
  const price = useTextField(form, 'sell_price_amount');
  const threshold = useTextField(form, 'default_low_stock_threshold');
  const status = useTextField(form, 'status');
  const errors = form.formState.errors;
  const sold = form.watch('is_sellable') === SALE.SOLD;

  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);
  // The form that follows a Reload starts from the stored product with the typed values on top, once.
  const applied = useRef(false);
  useEffect(() => {
    if (applied.current || typed === undefined) return;
    applied.current = true;
    for (const member of PRODUCT_FIELDS) {
      const value = typed[member];
      if (value !== undefined) form.setValue(member, value, { shouldDirty: true });
    }
  }, [typed, form]);
  // Leaving with unsaved edits — Cancel, a link, Back, closing the tab — asks through the one shared guard.
  useUnsavedChanges(dirty);

  const submit = form.handleSubmit(async (body) => {
    setAlert(null);
    setConflict(false);
    // Nothing changed: no request, so `updated_at` does not move for nothing.
    if (product !== undefined && isUnchanged(body)) {
      onCancel();
      return;
    }
    try {
      const saved = await save(body);
      toast.success(t(product === undefined ? 'products.toast.created' : 'products.toast.saved'));
      onSaved(saved);
    } catch (error) {
      const problem = refusalOf(error);
      if (!(error instanceof ApiProblem)) {
        setAlert(NO_ANSWER);
      } else if (problem.code === ErrorCode.ALREADY_EXISTS) {
        for (const field of takenFields(error.problem, body)) {
          form.setError(field, { type: ErrorCode.ALREADY_EXISTS, message: '{}' });
        }
        form.setFocus('name_mm');
      } else if (problem.code === ErrorCode.CATEGORY_INACTIVE) {
        form.setError('category_id', { type: ErrorCode.CATEGORY_INACTIVE, message: '{}' });
      } else if (problem.code === ErrorCode.CONFLICT) {
        setConflict(true);
      } else {
        setAlert(applyProblem(form, error.problem));
      }
    }
  });

  const reload =
    onReload === undefined
      ? undefined
      : async () => {
          setAlert(null);
          try {
            await onReload(form.getValues());
          } catch (error) {
            setAlert(refusalOf(error));
          }
        };

  const options = [
    ...categories.map((item) => ({ value: item.id, label: localized(item, 'name', locale) })),
    ...(product !== undefined && !categories.some((item) => item.id === product.category.id)
      ? [{ value: product.category.id, label: localized(product.category, 'name', locale) }]
      : []),
  ].map((option) => ({ ...option, testId: `product-category-${option.value}` }));
  const taken = (field: 'name_mm' | 'sku') => {
    const error = fieldErrorOf(errors, field);
    if (error === undefined || error.code !== ErrorCode.ALREADY_EXISTS) return error;
    const both = errors.name_mm !== undefined && errors.sku !== undefined;
    return both
      ? error
      : {
          ...error,
          message: t(field === 'sku' ? 'products.field.skuTaken' : 'products.field.nameTaken'),
        };
  };
  const categoryError = fieldErrorOf(errors, 'category_id');
  const categoryShown =
    categoryError?.code === ErrorCode.CATEGORY_INACTIVE
      ? { ...categoryError, message: t('products.field.categoryInactive') }
      : categoryError;
  const nameError = taken('name_mm') ?? fieldErrorOf(errors, 'name_en');

  return (
    <form
      noValidate
      className="grid max-w-[720px] gap-6"
      data-testid="product-form"
      onSubmit={(event) => void submit(event)}
    >
      {conflict && reload !== undefined ? (
        <div
          role="alert"
          data-testid="product-conflict-banner"
          className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-warning-subtle p-3"
        >
          <TriangleAlert aria-hidden className="size-5 shrink-0 text-warning" />
          <p className="min-w-0 flex-1 text-sm">{t('error.conflict')}</p>
          <Button onClick={reload} data-testid="product-reload">
            {t('settings.company.reload')}
          </Button>
        </div>
      ) : null}
      {alert === null ? null : <FormAlert problem={alert} data-testid="product-alert" />}

      <div data-testid="product-field-category_id">
        <ChoiceGroup
          label={t('products.field.category')}
          required
          options={options}
          value={category.value === '' ? null : category.value}
          onChange={category.onChange}
          {...(categoryShown === undefined ? {} : { error: categoryShown })}
        />
      </div>

      <div data-testid="product-field-name_mm">
        <FormField label={t('products.field.name')} error={nameError}>
          {(control) => (
            <BilingualInput
              {...control}
              required
              maxLength={ProductLimits.NAME_MAX}
              value={{ mm: mm.value, en: en.value === '' ? null : en.value }}
              onChange={(next) => {
                mm.onChange(next.mm);
                en.onChange(next.en ?? '');
              }}
              onBlur={(event) => {
                mm.onBlur(event);
                en.onBlur(event);
              }}
              ref={mm.ref}
              enRef={en.ref}
              testIds={{ mm: 'product-name-mm', en: 'product-name-en' }}
            />
          )}
        </FormField>
      </div>

      <div data-testid="product-field-sku">
        <FormField label={t('products.field.sku')} error={taken('sku')}>
          {(control) => (
            <TextInput
              {...control}
              {...sku}
              maxLength={ProductLimits.SKU_MAX}
              data-testid="product-sku"
            />
          )}
        </FormField>
      </div>

      <div data-testid="product-field-is_sellable">
        <ChoiceGroup
          label={t('products.field.sale')}
          options={[
            {
              value: SALE.SOLD,
              label: t('products.field.sellable.sold'),
              testId: 'product-sold',
            },
            {
              value: SALE.SHOP_USE,
              label: t('products.field.sellable.shopUse'),
              testId: 'product-shop-use',
            },
          ]}
          value={sale.value === SALE.SHOP_USE ? SALE.SHOP_USE : SALE.SOLD}
          onChange={sale.onChange}
        />
      </div>

      {sold ? (
        <div data-testid="product-field-sell_price_amount">
          <FormField
            label={t('products.field.sellPrice')}
            required
            error={fieldErrorOf(errors, 'sell_price_amount')}
          >
            {(control) => (
              <MoneyInput
                {...control}
                value={price.value === '' ? null : moneyFromWire(Number(price.value))}
                onChange={(next: Mmk | null) =>
                  price.onChange(next === null ? '' : String(moneyToWire(next)))
                }
                onBlur={() => void form.trigger('sell_price_amount')}
              />
            )}
          </FormField>
        </div>
      ) : null}

      <div data-testid="product-field-default_low_stock_threshold">
        <FormField
          label={t('products.field.threshold')}
          helper={t('products.field.thresholdHelp')}
          error={fieldErrorOf(errors, 'default_low_stock_threshold')}
        >
          {(control) => (
            <TextInput
              {...control}
              {...threshold}
              inputMode="numeric"
              data-testid="product-threshold"
            />
          )}
        </FormField>
      </div>

      {product === undefined ? null : (
        <div data-testid="product-field-status">
          <ChoiceGroup
            label={t('products.field.status')}
            options={[
              {
                value: STATUS.ACTIVE,
                label: t('status.products.ACTIVE'),
                testId: 'product-active',
              },
              {
                value: STATUS.INACTIVE,
                label: t('status.products.INACTIVE'),
                testId: 'product-inactive',
              },
            ]}
            value={status.value === STATUS.INACTIVE ? STATUS.INACTIVE : STATUS.ACTIVE}
            onChange={status.onChange}
          />
        </div>
      )}

      <div className={ACTION_BAR}>
        <Button onClick={onCancel} data-testid="product-cancel">
          {t('common.action.cancel')}
        </Button>
        <Button
          type="submit"
          variant="primary"
          loading={form.formState.isSubmitting}
          data-testid="product-save"
        >
          {t('common.action.save')}
        </Button>
      </div>
    </form>
  );
}
