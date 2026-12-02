'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useRef, useState } from 'react';

import { isLocale } from '@point/i18n';
import {
  type Problem,
  type ProductPick,
  type StockTransfer,
  type TransferCreate,
  TransferLimits,
  ErrorCode,
  errorMessageKey,
  localized,
  todayMmt,
} from '@point/shared';
import {
  ALL_BRANCHES,
  Button,
  ChoiceGroup,
  ConfirmDialog,
  DataText,
  Dialog,
  FormAlert,
  FormField,
  ReasonDialog,
  Skeleton,
  TextInput,
  applyProblem,
  fieldErrorOf,
  toast,
  useAppForm,
  useFieldArray,
  useGuardedRouter,
  useNow,
  useTextField,
  useUnsavedChanges,
} from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { useBranches } from '../../lib/branches/queries';
import { usePickableEmployees } from '../../lib/prices/queries';
import { screenProblem } from '../../lib/pos/problem';
import { useBranch } from '../../lib/session/branch';
import { useTransferAccess } from '../../lib/transfers/access';
import {
  RECEIVER_ALL,
  RECEIVER_ONE,
  type TransferFormValues,
  draftChanges,
  draftFormSchema,
  draftValuesOf,
  emptyDraftValues,
} from '../../lib/transfers/form-values';
import {
  useCancelTransfer,
  useCreateTransfer,
  useReplaceTransferItems,
  useSendTransfer,
  useUpdateTransfer,
} from '../../lib/transfers/queries';
import { useBranchName } from '../../lib/transfers/use-names';
import { useWarningSentences } from '../../lib/transfers/warnings';
import { ProductPicker } from '../stock/ProductPicker';

// The draft form (add-stock-transfers spec "The transfers screens" · AD-STK-04 · AD-FORM-01 / 04 / 08 / 14 ·
// AD-CONF-01 / 02 · AD-RSN-01 · design D4 · D5 · D11 · task 6.3 / 6.4): *From* — the branches where the caller
// holds `transfer.create`, the branch chip's by default (a stored draft's sending branch never changes) —, *To*,
// the receiver ("One person" through P1.EMP.09, or "All branch staff"), the notes, and the lines through the
// product picker (`purpose=transfer`) with **empty** quantity fields (Fresha defaulted to 10). Save is never
// disabled by an empty field: the form says what is missing. On a stored draft Save sends only what changed — the
// header by P6.TRF.05, the lines by P6.TRF.06, each with the `updated_at` the last answer gave —, and the sticky
// bar offers **Send** (asks first) and **Cancel transfer** (asks for a reason) where the transfer's `actions` allow.
// Send with unsaved edits asks to save first. A refusal that names a field lands under it; 409 `conflict` offers
// Reload. Leaving with unsaved edits asks through the shared guard (AD-FORM-08).

const ACTION_BAR =
  'sticky bottom-[calc(--spacing(14)+1px+env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center gap-2 border-t border-border bg-background py-3 md:bottom-0 md:justify-end';

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };
type Form = ReturnType<typeof useAppForm<TransferFormValues, TransferCreate>>;

/** One line: the product and its quantity field, which starts empty (AD-STK-04). */
function Line({
  form,
  index,
  onRemove,
}: Readonly<{ form: Form; index: number; onRemove: () => void }>) {
  const t = useTranslations('transfers');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const field = useTextField(form, `items.${index}.quantity_sent`);
  const line = form.getValues(`items.${index}`);
  return (
    <li
      className="grid gap-2 rounded-md border border-border p-3 md:grid-cols-[1fr_10rem_auto] md:items-start"
      data-testid={`transfer-line-${line.product_id}`}
    >
      <div className="grid min-w-0 gap-0.5">
        <span className="font-semibold break-words">
          <DataText>{localized(line, 'name', locale)}</DataText>
        </span>
        {line.sku === null ? null : (
          <span className="text-sm text-muted-foreground">
            <DataText>{line.sku}</DataText>
          </span>
        )}
      </div>
      <FormField
        label={t('field.quantity')}
        required
        error={fieldErrorOf(form.formState.errors, `items.${index}.quantity_sent`)}
      >
        {(control) => (
          <TextInput
            {...control}
            {...field}
            inputMode="numeric"
            data-testid={`transfer-quantity-${line.product_id}`}
          />
        )}
      </FormField>
      <Button onClick={onRemove} data-testid={`transfer-remove-${line.product_id}`}>
        {t('removeLine')}
      </Button>
    </li>
  );
}

/** The receiver's person, chosen among the receiving branch's pickable employees (P1.EMP.09 — TR9 = A). */
function PersonField({ form, toBranchId }: Readonly<{ form: Form; toBranchId: string }>) {
  const t = useTranslations('transfers');
  const now = useNow();
  const branchName = useBranchName();
  const people = usePickableEmployees(toBranchId, todayMmt(now));
  const chosen = form.watch('receiver_employee_id');
  if (people.data === undefined) {
    if (people.isError) {
      const { code } = screenProblem(people.error);
      return <FormAlert problem={{ code, request_id: '' }} />;
    }
    return <Skeleton shape="row" />;
  }
  if (people.data.length === 0) {
    return (
      <p role="status" className="text-sm" data-testid="receiver-none-visible">
        {t('receiver.noneVisible', { branch: branchName(toBranchId) })}
      </p>
    );
  }
  return (
    <ChoiceGroup
      label={t('field.person')}
      required
      value={chosen ?? null}
      onChange={(id) =>
        form.setValue('receiver_employee_id', id, { shouldDirty: true, shouldValidate: true })
      }
      options={people.data.map((person) => ({
        value: person.id,
        label: person.display_name,
        testId: `receiver-person-${person.id}`,
      }))}
      error={fieldErrorOf(form.formState.errors, 'receiver_employee_id')}
      data-testid="receiver-person"
    />
  );
}

export interface TransferDraftFormProps {
  /** The stored DRAFT to edit; absent for a new transfer. */
  readonly transfer?: StockTransfer;
  /** Loads the transfer again (a conflict's *Reload*); resolves to the stored transfer. */
  readonly onReload?: () => Promise<StockTransfer | undefined>;
}

export function TransferDraftForm({ transfer, onReload }: TransferDraftFormProps) {
  const t = useTranslations('transfers');
  const tRoot = useTranslations();
  const tCommon = useTranslations('common.action');
  const tStock = useTranslations('stock.picker');
  const router = useGuardedRouter();
  const access = useTransferAccess();
  const { branchId } = useBranch();
  const branchName = useBranchName();
  const sentences = useWarningSentences();
  const branches = useBranches().data ?? [];
  const create = useCreateTransfer();
  const update = useUpdateTransfer(transfer?.id ?? '');
  const replace = useReplaceTransferItems(transfer?.id ?? '');
  const send = useSendTransfer(transfer?.id ?? '');
  const cancel = useCancelTransfer(transfer?.id ?? '');
  const stored = useRef(transfer);
  stored.current = transfer;
  const [alert, setAlert] = useState<Refusal | null>(null);
  const [saveFirst, setSaveFirst] = useState(false);
  const [picking, setPicking] = useState(false);
  const [dialog, setDialog] = useState<'send' | 'cancel' | null>(null);

  const defaultFrom =
    branchId !== ALL_BRANCHES && access.canCreate(branchId) ? branchId : undefined;
  const form = useAppForm<TransferFormValues, TransferCreate>(draftFormSchema, {
    defaultValues: transfer === undefined ? emptyDraftValues(defaultFrom) : draftValuesOf(transfer),
  });
  const lines = useFieldArray({ control: form.control, name: 'items' });
  const from = form.watch('from_branch_id');
  const to = form.watch('to_branch_id');
  const receiverType = form.watch('receiver_type');
  const dirty = form.formState.isDirty;
  useUnsavedChanges(dirty);

  const setValue = (name: 'from_branch_id' | 'to_branch_id' | 'receiver_type', value: string) =>
    form.setValue(name, value, { shouldDirty: true, shouldValidate: true });

  const addProduct = (product: ProductPick) => {
    setPicking(false);
    if (form.getValues('items').some((line) => line.product_id === product.id)) return;
    lines.append({
      line_id: '',
      product_id: product.id,
      name_mm: product.name_mm,
      name_en: product.name_en ?? null,
      sku: product.sku ?? null,
      quantity_sent: '',
    });
  };

  /** A refusal of a request: under its field when it names one, else the alert at the top (AD-FORM-04). */
  const refuse = (error: unknown) => {
    if (!(error instanceof ApiProblem)) {
      setAlert(NO_ANSWER);
      return;
    }
    const { problem } = error;
    const field = (name: 'to_branch_id' | 'receiver_employee_id') => {
      form.setError(name, { type: problem.code, message: '{}' }, { shouldFocus: true });
      setAlert(null);
    };
    if (problem.code === ErrorCode.SAME_BRANCH) {
      field('to_branch_id');
    } else if (problem.code === ErrorCode.RECEIVER_NOT_AT_BRANCH) {
      field('receiver_employee_id');
    } else if (problem.code === ErrorCode.DUPLICATE_LINE) {
      const productId = screenProblem(error).context?.['product_id'];
      const index = form.getValues('items').findIndex((line) => line.product_id === productId);
      if (index < 0) {
        setAlert(problem);
      } else {
        form.setError(`items.${index}.quantity_sent`, { type: problem.code, message: '{}' });
        setAlert(null);
      }
    } else {
      setAlert(applyProblem(form, problem));
    }
  };

  const submit = form.handleSubmit(async (body) => {
    setAlert(null);
    setSaveFirst(false);
    try {
      let current = stored.current;
      if (current === undefined) {
        const created = await create.mutateAsync(body);
        form.reset(draftValuesOf(created));
        toast.success(t('toast.saved'));
        router.bypass(() => router.push(`/stock/transfers/${created.id}`));
        return;
      }
      const changes = draftChanges(current, body);
      let expected = current.updated_at;
      if (changes.header !== null) {
        current = await update.mutateAsync({ ...changes.header, expected_updated_at: expected });
        expected = current.updated_at;
      }
      if (changes.items !== null) {
        current = await replace.mutateAsync({
          items: changes.items,
          expected_updated_at: expected,
        });
      }
      form.reset(draftValuesOf(current));
      toast.success(t('toast.saved'));
    } catch (error) {
      refuse(error);
    }
  });

  const reload = async () => {
    const fresh = await onReload?.();
    if (fresh === undefined) return;
    form.reset(draftValuesOf(fresh));
    setAlert(null);
  };

  const sendNow = async () => {
    setDialog(null);
    if (transfer === undefined) return;
    try {
      const sent = await send.mutateAsync({ expected_updated_at: transfer.updated_at });
      form.reset(draftValuesOf(sent));
      toast.success([t('toast.sent'), ...sentences(sent)].join(' '));
    } catch (error) {
      refuse(error);
    }
  };

  const cancelNow = async (reason: string | null | undefined) => {
    try {
      const cancelled = await cancel.mutateAsync({ reason: reason ?? '' });
      form.reset(draftValuesOf(cancelled));
      setDialog(null);
      toast.success(t('toast.cancelled'));
    } catch (error) {
      setDialog(null);
      refuse(error);
    }
  };

  const fromOptions = branches
    .filter((branch) => access.canCreate(branch.id))
    .map((branch) => ({
      value: branch.id,
      label: branchName(branch.id),
      testId: `transfer-from-${branch.id}`,
    }));
  const toOptions = branches
    .filter((branch) => branch.id !== from)
    .map((branch) => ({
      value: branch.id,
      label: branchName(branch.id),
      testId: `transfer-to-${branch.id}`,
    }));
  const notes = useTextField(form, 'notes');
  const errors = form.formState.errors;
  const itemsError = fieldErrorOf(errors, 'items');
  const alertIsConflict = alert?.code === ErrorCode.CONFLICT;

  return (
    <form
      noValidate
      className="mx-auto grid w-full max-w-[960px] gap-6"
      data-testid="transfer-form"
      onSubmit={(event) => void submit(event)}
    >
      {alert === null ? null : (
        <div className="grid gap-2">
          <FormAlert problem={alert} data-testid="transfer-alert" />
          {alertIsConflict && onReload !== undefined ? (
            <div>
              <Button onClick={() => void reload()} data-testid="transfer-reload">
                {t('reload')}
              </Button>
            </div>
          ) : null}
        </div>
      )}
      {saveFirst ? (
        <p
          role="alert"
          className="rounded-md border border-destructive p-3 text-sm text-destructive"
          data-testid="transfer-save-first"
        >
          {t('saveFirst')}
        </p>
      ) : null}

      {transfer === undefined ? (
        <ChoiceGroup
          label={t('field.from')}
          required
          value={from ?? null}
          onChange={(id) => setValue('from_branch_id', id)}
          options={fromOptions}
          error={fieldErrorOf(errors, 'from_branch_id')}
          data-testid="transfer-from"
        />
      ) : (
        <p className="grid gap-0.5">
          <span className="text-sm font-semibold">{t('field.from')}</span>
          <span data-testid="transfer-from-fixed">
            {from === undefined ? '' : branchName(from)}
          </span>
        </p>
      )}
      <ChoiceGroup
        label={t('field.to')}
        required
        value={to ?? null}
        onChange={(id) => {
          setValue('to_branch_id', id);
          form.setValue('receiver_employee_id', undefined, { shouldDirty: true });
        }}
        options={toOptions}
        error={fieldErrorOf(errors, 'to_branch_id')}
        data-testid="transfer-to"
      />
      <div className="grid gap-3">
        <ChoiceGroup
          label={t('field.receiver')}
          required
          value={receiverType ?? null}
          onChange={(value) => {
            setValue('receiver_type', value);
            if (value === RECEIVER_ALL) form.setValue('receiver_employee_id', undefined);
          }}
          options={[
            { value: RECEIVER_ONE, label: t('receiver.one'), testId: 'receiver-one' },
            { value: RECEIVER_ALL, label: t('receiver.all'), testId: 'receiver-all' },
          ]}
          error={fieldErrorOf(errors, 'receiver_type')}
        />
        {receiverType === RECEIVER_ONE && to !== undefined ? (
          <PersonField form={form} toBranchId={to} />
        ) : null}
      </div>
      <FormField label={t('field.notes')} error={fieldErrorOf(errors, 'notes')}>
        {(control) => (
          <TextInput
            {...control}
            {...notes}
            multiline
            maxLength={TransferLimits.NOTES_MAX}
            data-testid="transfer-notes"
          />
        )}
      </FormField>

      <section className="grid gap-3" aria-labelledby="transfer-lines-title">
        <h2 id="transfer-lines-title" className="text-lg font-semibold">
          {t('field.lines')}
        </h2>
        {lines.fields.length === 0 ? null : (
          <ul className="grid gap-2" data-testid="transfer-lines">
            {lines.fields.map((field, index) => (
              <Line key={field.id} form={form} index={index} onRemove={() => lines.remove(index)} />
            ))}
          </ul>
        )}
        {itemsError === undefined ? null : (
          <p role="alert" className="text-sm text-destructive" data-testid="transfer-lines-error">
            {tRoot(errorMessageKey(itemsError.code), itemsError.params)}
          </p>
        )}
        <div>
          {from === undefined ? (
            <p className="text-sm text-muted-foreground">{t('chooseFromFirst')}</p>
          ) : (
            <Button onClick={() => setPicking(true)} data-testid="transfer-add-product">
              {t('addProduct')}
            </Button>
          )}
        </div>
      </section>

      <div className={ACTION_BAR}>
        <Button onClick={() => router.push('/stock/transfers')} data-testid="transfer-leave">
          {tCommon('cancel')}
        </Button>
        {transfer?.actions.can_cancel === true ? (
          <Button
            variant="destructive"
            onClick={() => setDialog('cancel')}
            data-testid="transfer-cancel"
          >
            {t('cancel.title')}
          </Button>
        ) : null}
        <Button
          type="submit"
          variant="primary"
          loading={form.formState.isSubmitting}
          data-testid="transfer-save"
        >
          {tCommon('save')}
        </Button>
        {transfer?.actions.can_send === true ? (
          <Button
            variant="primary"
            onClick={() => {
              if (dirty) setSaveFirst(true);
              else setDialog('send');
            }}
            data-testid="transfer-send"
          >
            {t('send.action')}
          </Button>
        ) : null}
      </div>

      <Dialog open={picking} onOpenChange={setPicking} title={tStock('title')}>
        {from === undefined ? null : (
          <ProductPicker branchId={from} purpose="transfer" onPick={addProduct} />
        )}
      </Dialog>
      <ConfirmDialog
        open={dialog === 'send'}
        title={t('send.title')}
        consequence={t('send.body', { branch: from === undefined ? '' : branchName(from) })}
        confirmLabel={t('send.title')}
        onConfirm={() => void sendNow()}
        onCancel={() => setDialog(null)}
      />
      <ReasonDialog
        open={dialog === 'cancel'}
        title={t('cancel.title')}
        consequence={t('cancel.consequence')}
        source={{ type: 'free' }}
        confirmLabel={t('cancel.title')}
        keepLabel={t('cancel.keep')}
        noteLabel={t('cancel.reason')}
        noteMaxLength={TransferLimits.CANCEL_REASON_MAX}
        destructive
        onConfirm={(result) => cancelNow(result.note)}
        onCancel={() => setDialog(null)}
      />
    </form>
  );
}
