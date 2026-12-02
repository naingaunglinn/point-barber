'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';

import {
  ErrorCode,
  type Problem,
  type ProductCategory,
  type ProductCategoryCreate,
  ProductCategoryLimits,
  type ProductCategoryUpdate,
} from '@point/shared';
import {
  BilingualInput,
  Button,
  ChoiceGroup,
  Dialog,
  FormAlert,
  FormField,
  applyProblem,
  fieldErrorOf,
  toast,
  useAppForm,
  useTextField,
} from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import {
  type CategoryFormValues,
  STATUS,
  categoryValues,
  createFormSchema,
  emptyCategoryValues,
  updateFormSchema,
} from '../../lib/products/category-values';
import { useCreateCategory, useUpdateCategory } from '../../lib/products/queries';

// The category dialog of the product screen's panel (add-product-catalogue spec "The products screen and its
// category panel" · AD-SET-04 · AD-FORM-01 / 02 / 04 / 08 / 09 · AD-RT-02 · design D11a), as the cancel-reason
// dialog: the Myanmar name (`BilingualInput`, required), the English name and, on edit, Status. Validated
// with the API's schema; the server's `errors[]` under their fields, 409 `already_exists` under the Myanmar
// name, 409 `conflict` (with Reload) in the alert at the top. Closing with edits asks "Discard changes?".

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };
const refusalOf = (error: unknown): Refusal =>
  error instanceof ApiProblem ? error.problem : NO_ANSWER;

export interface CategoryDialogProps {
  /** The category being renamed; absent for Add category. */
  readonly category?: ProductCategory;
  readonly onClose: () => void;
  /** Loads the list again after a 409 `conflict`; answers the stored category. */
  readonly onReload: () => Promise<ProductCategory | undefined>;
}

export function CategoryDialog(props: CategoryDialogProps) {
  // After Reload the form starts again from the stored category (AD-RT-02).
  const [category, setCategory] = useState(props.category);
  return (
    <CategoryFormDialog
      key={category?.updated_at ?? 'new'}
      {...props}
      category={category}
      onReload={async () => {
        const next = await props.onReload();
        setCategory(next);
        return next;
      }}
    />
  );
}

function CategoryFormDialog({ category: stored, onClose, onReload }: CategoryDialogProps) {
  const t = useTranslations();
  const formId = useId();
  const values = stored === undefined ? emptyCategoryValues() : categoryValues(stored);
  const form = useAppForm<CategoryFormValues, ProductCategoryCreate | ProductCategoryUpdate>(
    stored === undefined ? createFormSchema : updateFormSchema(values, stored.updated_at),
    { defaultValues: values },
  );
  const create = useCreateCategory();
  const update = useUpdateCategory(stored?.id ?? '');
  const [alert, setAlert] = useState<Refusal | null>(null);
  const [conflict, setConflict] = useState(false);
  const [asking, setAsking] = useState(false);
  const mm = useTextField(form, 'name_mm');
  const en = useTextField(form, 'name_en');
  const status = useTextField(form, 'status');
  const errors = form.formState.errors;
  const nameError = fieldErrorOf(errors, 'name_mm') ?? fieldErrorOf(errors, 'name_en');
  const dirty = form.formState.isDirty;

  useEffect(() => {
    if (!dirty) return undefined;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [dirty]);

  const close = () => (dirty ? setAsking(true) : onClose());

  const submit = form.handleSubmit(async (body) => {
    setAlert(null);
    setConflict(false);
    // Nothing changed: no request, so `updated_at` does not move for nothing.
    if ('expected_updated_at' in body && Object.keys(body).length === 1) {
      onClose();
      return;
    }
    try {
      await ('expected_updated_at' in body ? update.mutateAsync(body) : create.mutateAsync(body));
      toast.success(t('product_categories.toast.saved'));
      onClose();
    } catch (error) {
      const problem = refusalOf(error);
      if (problem.code === ErrorCode.ALREADY_EXISTS) {
        form.setError('name_mm', { type: ErrorCode.ALREADY_EXISTS }, { shouldFocus: true });
      } else if (problem.code === ErrorCode.CONFLICT) {
        setConflict(true);
      } else {
        setAlert(error instanceof ApiProblem ? applyProblem(form, error.problem) : NO_ANSWER);
      }
    }
  });

  const reload = async () => {
    setAlert(null);
    try {
      await onReload();
    } catch (error) {
      setAlert(refusalOf(error));
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? undefined : close())}
      title={
        stored === undefined
          ? t('product_categories.form.titleNew')
          : t('product_categories.form.titleEdit')
      }
    >
      <form
        id={formId}
        noValidate
        className="grid gap-6"
        data-testid="category-form"
        onSubmit={(event) => void submit(event)}
      >
        {conflict ? (
          <div className="flex flex-wrap items-center gap-3" data-testid="category-conflict">
            <FormAlert problem={{ code: ErrorCode.CONFLICT, request_id: '' }} />
            <Button onClick={reload} data-testid="category-reload">
              {t('settings.company.reload')}
            </Button>
          </div>
        ) : null}
        {alert === null ? null : <FormAlert problem={alert} data-testid="category-alert" />}

        <div data-testid="category-field-name_mm">
          <FormField label={t('product_categories.field.name')} error={nameError}>
            {(control) => (
              <BilingualInput
                {...control}
                required
                maxLength={ProductCategoryLimits.NAME_MAX}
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
                testIds={{ mm: 'category-name-mm', en: 'category-name-en' }}
              />
            )}
          </FormField>
        </div>

        {stored === undefined ? null : (
          <div className="grid gap-1" data-testid="category-field-status">
            <ChoiceGroup
              label={t('product_categories.field.status')}
              options={[
                {
                  value: STATUS.ACTIVE,
                  label: t('product_categories.field.active'),
                  testId: 'category-active',
                },
                {
                  value: STATUS.INACTIVE,
                  label: t('product_categories.field.inactive'),
                  testId: 'category-inactive',
                },
              ]}
              value={status.value}
              onChange={status.onChange}
            />
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button onClick={close} data-testid="category-cancel">
            {t('common.action.cancel')}
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            loading={form.formState.isSubmitting}
            data-testid="category-save"
          >
            {t('common.action.save')}
          </Button>
        </div>

        <Dialog
          open={asking}
          onOpenChange={setAsking}
          role="alertdialog"
          title={t('common.form.discard.title')}
          footer={
            <>
              <Button onClick={() => setAsking(false)}>{t('common.action.keepEditing')}</Button>
              <Button
                variant="destructive"
                onClick={() => {
                  setAsking(false);
                  onClose();
                }}
              >
                {t('common.action.discard')}
              </Button>
            </>
          }
        />
      </form>
    </Dialog>
  );
}
