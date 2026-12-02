'use client';

import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';

import {
  ErrorCode,
  type Problem,
  type Supplier,
  type SupplierCreate,
  SupplierLimits,
  SupplierStatus,
  type SupplierUpdate,
} from '@point/shared';
import {
  Button,
  ChoiceGroup,
  ConfirmDialog,
  Drawer,
  ErrorState,
  FormAlert,
  FormField,
  Skeleton,
  StatusBadge,
  TextInput,
  applyProblem,
  fieldErrorOf,
  toast,
  useAppForm,
  useTextField,
} from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { screenProblem } from '../../lib/pos/problem';
import { MainQueryState } from '../../lib/session/main-query-state';
import { useSupplierAccess } from '../../lib/suppliers/access';
import {
  type SupplierFormValues,
  STATUS,
  createFormSchema,
  emptySupplierValues,
  supplierValues,
  updateFormSchema,
} from '../../lib/suppliers/form-values';
import {
  useArchiveSupplier,
  useCreateSupplier,
  useRestoreSupplier,
  useSupplier,
  useUpdateSupplier,
} from '../../lib/suppliers/queries';

// The supplier drawer of Stock › Suppliers (add-product-catalogue spec "The suppliers screen" · AD-NAV-06 ·
// AD-FORM-01 / 02 / 04 / 08 · AD-CONF-02 · AD-RT-02 · design D11): `?drawer=supplier:new` / `supplier:<id>`, so
// the address opens it and Back closes it. The form — name (required), phone (free text), address, notes and,
// on edit, Status — is validated with the API's schema; the server's `errors[]` land under their fields, 409
// `already_exists` under the name, 409 `conflict` keeps the input and shows the banner with Reload. Save sends
// only the changed members and the `updated_at` the form loaded. Archive asks in a confirm dialog; an archived
// supplier shows its values as text and offers Restore. Without company-scope `supplier.update` the values are
// text and there is no Save. Closing with unsaved edits asks "Discard changes?" (the drawer's own prompt).

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };
const refusalOf = (error: unknown): Refusal =>
  error instanceof ApiProblem ? error.problem : NO_ANSWER;

const FORM_ID = 'supplier-form';

export interface SupplierDrawerProps {
  /** `new` for Add supplier, else the id of the supplier. */
  readonly target: string;
  readonly onClose: () => void;
}

/** The address key of the drawer (`?drawer=supplier:<id>`). */
export const supplierDrawerKey = (target: string) => `supplier:${target}`;

export function SupplierDrawer({ target, onClose }: SupplierDrawerProps) {
  const t = useTranslations('suppliers');
  const query = useSupplier(target, target !== 'new');
  if (target === 'new') return <DrawerBody target="new" onClose={onClose} />;
  if (query.data === undefined) {
    const { code, request_id } = screenProblem(query.error);
    return (
      <Drawer
        open
        onOpenChange={(open) => (open ? undefined : onClose())}
        title={t('form.titleEdit')}
        urlKey={supplierDrawerKey(target)}
      >
        {query.isError ? (
          <MainQueryState error={query.error}>
            <ErrorState
              problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
              onRetry={() => query.refetch()}
            />
          </MainQueryState>
        ) : (
          <div aria-busy="true" data-testid="supplier-loading">
            <Skeleton shape="row" count={4} />
          </div>
        )}
      </Drawer>
    );
  }
  return (
    <DrawerBody
      target={target}
      supplier={query.data}
      reload={async () => {
        const { data } = await query.refetch({ throwOnError: true });
        if (data === undefined) throw new Error('GET /v1/suppliers/:id answered no supplier');
        return data;
      }}
      onClose={onClose}
    />
  );
}

function DrawerBody({
  target,
  supplier,
  reload,
  onClose,
}: Readonly<{
  target: string;
  supplier?: Supplier;
  reload?: () => Promise<Supplier>;
  onClose: () => void;
}>) {
  // The form edits the supplier as it was opened: a newer one (another user's save, a focus refetch) only
  // restarts it while it holds no edit; a save or Reload starts it again from the answer (AD-RT-02).
  const [base, setBase] = useState(supplier);
  const [version, setVersion] = useState(0);
  const [dirty, setDirty] = useState(false);
  const restart = (next: Supplier) => {
    setBase(next);
    setVersion((value) => value + 1);
    setDirty(false);
  };
  useEffect(() => {
    if (supplier !== undefined && !dirty && supplier.updated_at !== base?.updated_at)
      restart(supplier);
  });
  return (
    <SupplierPanel
      key={version}
      target={target}
      supplier={base}
      onDirtyChange={setDirty}
      onClose={onClose}
      onReload={async () => {
        if (reload !== undefined) restart(await reload());
      }}
    />
  );
}

function SupplierPanel({
  target,
  supplier,
  onDirtyChange,
  onClose,
  onReload,
}: Readonly<{
  target: string;
  supplier: Supplier | undefined;
  onDirtyChange: (dirty: boolean) => void;
  onClose: () => void;
  onReload: () => Promise<void>;
}>) {
  const t = useTranslations();
  const access = useSupplierAccess();
  const create = useCreateSupplier();
  const update = useUpdateSupplier(supplier?.id ?? '');
  const archive = useArchiveSupplier();
  const restore = useRestoreSupplier();
  const stored = useMemo(
    () => (supplier === undefined ? emptySupplierValues() : supplierValues(supplier)),
    [supplier],
  );
  const schema = useMemo(
    () =>
      supplier === undefined ? createFormSchema : updateFormSchema(stored, supplier.updated_at),
    [supplier, stored],
  );
  const form = useAppForm<SupplierFormValues, SupplierCreate | SupplierUpdate>(schema, {
    defaultValues: stored,
  });
  const [alert, setAlert] = useState<Refusal | null>(null);
  const [conflict, setConflict] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const name = useTextField(form, 'name');
  const phone = useTextField(form, 'phone');
  const address = useTextField(form, 'address');
  const notes = useTextField(form, 'notes');
  const status = useTextField(form, 'status');
  const errors = form.formState.errors;
  const dirty = form.formState.isDirty;
  const archived = supplier?.archived_at !== null && supplier?.archived_at !== undefined;
  const editable = supplier === undefined ? access.create : access.update && !archived;

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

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
      toast.success(t('suppliers.toast.saved'));
      onClose();
    } catch (error) {
      const problem = refusalOf(error);
      if (problem.code === ErrorCode.ALREADY_EXISTS) {
        form.setError(
          'name',
          { type: ErrorCode.ALREADY_EXISTS, message: '{}' },
          { shouldFocus: true },
        );
      } else if (problem.code === ErrorCode.CONFLICT) {
        setConflict(true);
      } else {
        setAlert(error instanceof ApiProblem ? applyProblem(form, error.problem) : NO_ANSWER);
      }
    }
  });

  const run = async (action: () => Promise<unknown>, done: string) => {
    setAlert(null);
    try {
      await action();
      toast.success(done);
      onClose();
    } catch (error) {
      setAlert(refusalOf(error));
    }
  };

  const nameError = fieldErrorOf(errors, 'name');
  const nameShown =
    nameError?.code === ErrorCode.ALREADY_EXISTS
      ? { ...nameError, message: t('suppliers.field.nameTaken') }
      : nameError;

  const footer = (
    <>
      {supplier !== undefined && access.archive && !archived ? (
        <Button
          variant="destructive"
          onClick={() => setArchiving(true)}
          data-testid="supplier-archive"
        >
          {t('suppliers.archive.action')}
        </Button>
      ) : null}
      {supplier !== undefined && access.archive && archived ? (
        <Button
          onClick={() =>
            void run(() => restore.mutateAsync(supplier.id), t('suppliers.toast.restored'))
          }
          data-testid="supplier-restore"
        >
          {t('suppliers.restore.action')}
        </Button>
      ) : null}
      {editable ? (
        <Button
          type="submit"
          form={FORM_ID}
          variant="primary"
          loading={form.formState.isSubmitting}
          data-testid="supplier-save"
        >
          {t('common.action.save')}
        </Button>
      ) : null}
    </>
  );

  return (
    <Drawer
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={supplier === undefined ? t('suppliers.form.titleNew') : t('suppliers.form.titleEdit')}
      urlKey={supplierDrawerKey(target)}
      dirty={dirty}
      footer={footer}
    >
      <form
        id={FORM_ID}
        noValidate
        className="grid gap-6"
        data-testid="supplier-form"
        onSubmit={(event) => void submit(event)}
      >
        {conflict ? (
          <div
            role="alert"
            data-testid="supplier-conflict-banner"
            className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-warning-subtle p-3"
          >
            <TriangleAlert aria-hidden className="size-5 shrink-0 text-warning" />
            <p className="min-w-0 flex-1 text-sm">{t('error.conflict')}</p>
            <Button
              onClick={() => void onReload().catch((error: unknown) => setAlert(refusalOf(error)))}
              data-testid="supplier-reload"
            >
              {t('settings.company.reload')}
            </Button>
          </div>
        ) : null}
        {alert === null ? null : <FormAlert problem={alert} data-testid="supplier-alert" />}
        {archived ? <StatusBadge table="suppliers" state="ARCHIVED" /> : null}

        <div data-testid="supplier-field-name">
          <FormField label={t('suppliers.field.name')} required error={nameShown}>
            {(control) => (
              <TextInput
                {...control}
                {...name}
                maxLength={SupplierLimits.NAME_MAX}
                readOnly={!editable}
                data-testid="supplier-name"
              />
            )}
          </FormField>
        </div>
        <div data-testid="supplier-field-phone">
          <FormField label={t('suppliers.field.phone')} error={fieldErrorOf(errors, 'phone')}>
            {(control) => (
              <TextInput
                {...control}
                {...phone}
                inputMode="tel"
                maxLength={SupplierLimits.PHONE_MAX}
                readOnly={!editable}
                data-testid="supplier-phone"
              />
            )}
          </FormField>
        </div>
        <div data-testid="supplier-field-address">
          <FormField label={t('suppliers.field.address')} error={fieldErrorOf(errors, 'address')}>
            {(control) => (
              <TextInput
                {...control}
                {...address}
                multiline
                maxLength={SupplierLimits.ADDRESS_MAX}
                readOnly={!editable}
                data-testid="supplier-address"
              />
            )}
          </FormField>
        </div>
        <div data-testid="supplier-field-notes">
          <FormField label={t('suppliers.field.notes')} error={fieldErrorOf(errors, 'notes')}>
            {(control) => (
              <TextInput
                {...control}
                {...notes}
                multiline
                maxLength={SupplierLimits.NOTES_MAX}
                readOnly={!editable}
                data-testid="supplier-notes"
              />
            )}
          </FormField>
        </div>
        {supplier === undefined || !editable ? null : (
          <div data-testid="supplier-field-status">
            <ChoiceGroup
              label={t('suppliers.field.status')}
              options={[
                {
                  value: STATUS.ACTIVE,
                  label: t('status.suppliers.ACTIVE'),
                  testId: 'supplier-active',
                },
                {
                  value: STATUS.INACTIVE,
                  label: t('status.suppliers.INACTIVE'),
                  testId: 'supplier-inactive',
                },
              ]}
              value={status.value === STATUS.INACTIVE ? STATUS.INACTIVE : STATUS.ACTIVE}
              onChange={status.onChange}
            />
          </div>
        )}
        {supplier !== undefined && supplier.status === SupplierStatus.INACTIVE && !editable ? (
          <StatusBadge table="suppliers" code={supplier.status} />
        ) : null}
      </form>
      <ConfirmDialog
        open={archiving}
        title={t('suppliers.archive.title')}
        consequence={t('suppliers.archive.confirm', { name: supplier?.name ?? '' })}
        confirmLabel={t('suppliers.archive.action')}
        destructive
        onConfirm={() => {
          setArchiving(false);
          if (supplier !== undefined)
            return run(() => archive.mutateAsync(supplier.id), t('suppliers.toast.archived'));
          return undefined;
        }}
        onCancel={() => setArchiving(false)}
      />
    </Drawer>
  );
}
