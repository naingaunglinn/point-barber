'use client';

import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import type { UseFormReturn } from 'react-hook-form';

import {
  type AlreadyExistsContext,
  type CustomerDto,
  type CustomerUpdateBody,
  CustomerLimits,
  ErrorCode,
  type Problem,
  alreadyExistsContextSchema,
} from '@point/shared';
import {
  Button,
  Drawer,
  FormAlert,
  FormField,
  PhoneInput,
  TextInput,
  applyProblem,
  fieldErrorOf,
  useAppForm,
  useTextField,
} from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import {
  type CustomerFormValues,
  editFormSchema,
  editValuesOf,
} from '../../lib/customers/form-values';

// The Edit sheet of a customer's page (add-customer-management spec "The customer page edits, deactivates,
// archives and restores for the right holders" · AD-FORM-08 · AD-RT-02 · design D11 · D7 · D8 · task 4.8):
// the add form's three fields in a drawer — a full-screen sheet below 768 px — that sends only the changed
// members and `expected_updated_at`. 409 `conflict` (somebody saved first) shows the banner
// `customer.form.conflict` with *Reload*, which loads the customer again and keeps what was typed; 409
// `already_exists` shows `customer.form.phoneTaken` with *Open customer*; closing with unsaved edits asks
// "Discard changes?" (the drawer's own prompt, on its close button, Esc or Back). The sheet is mounted only while open, so each opening
// starts from the stored customer.

type EditForm = UseFormReturn<CustomerFormValues, unknown, CustomerUpdateBody>;

/** A refusal as the sheet shows it; a request that got no answer is `unknown` (the offline banner says why). */
type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };

function TextField({
  form,
  name,
  label,
  helper,
  required = false,
  multiline = false,
  maxLength,
}: Readonly<{
  form: EditForm;
  name: 'name' | 'notes';
  label: string;
  helper?: string;
  required?: boolean;
  multiline?: boolean;
  maxLength: number;
}>) {
  const field = useTextField(form, name);
  return (
    <div data-testid={`customer-field-${name}`}>
      <FormField
        label={label}
        required={required}
        {...(helper === undefined ? {} : { helper })}
        error={fieldErrorOf(form.formState.errors, name)}
      >
        {(control) => (
          <TextInput {...control} {...field} multiline={multiline} maxLength={maxLength} />
        )}
      </FormField>
    </div>
  );
}

function PhoneField({ form, label }: Readonly<{ form: EditForm; label: string }>) {
  const field = useTextField(form, 'phone');
  return (
    <div data-testid="customer-field-phone">
      <FormField label={label} required error={fieldErrorOf(form.formState.errors, 'phone')}>
        {(control) => (
          <PhoneInput
            {...control}
            name={field.name}
            value={field.value}
            onChange={(next) => field.onChange(next.raw)}
            onBlur={() => void form.trigger('phone')}
          />
        )}
      </FormField>
    </div>
  );
}

const FORM_ID = 'customer-edit-form';

export interface CustomerEditSheetProps {
  readonly customer: CustomerDto;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly save: (body: CustomerUpdateBody) => Promise<unknown>;
  /** Loads the customer again (*Reload* of the conflict banner). */
  readonly reload: () => Promise<unknown>;
  /** *Open customer* of the taken-phone alert. */
  readonly onOpen: (customerId: string) => void;
  readonly onSaved: () => void;
}

function EditSheetBody({
  customer,
  onOpenChange,
  save,
  reload,
  onOpen,
  onSaved,
}: Omit<CustomerEditSheetProps, 'open'>) {
  const t = useTranslations();
  const latest = useRef(customer);
  latest.current = customer;
  const [schema] = useState(() => editFormSchema(() => latest.current));
  const form = useAppForm<CustomerFormValues, CustomerUpdateBody>(schema, {
    defaultValues: editValuesOf(customer),
  });
  const [alert, setAlert] = useState<Refusal | null>(null);
  const [conflict, setConflict] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [taken, setTaken] = useState<AlreadyExistsContext | null>(null);

  const submit = form.handleSubmit(async (body) => {
    setAlert(null);
    setConflict(false);
    setTaken(null);
    try {
      await save(body);
      onSaved();
    } catch (error) {
      if (!(error instanceof ApiProblem)) {
        setAlert(NO_ANSWER);
        return;
      }
      const { problem } = error;
      const context = alreadyExistsContextSchema.safeParse(problem.context);
      if (problem.code === ErrorCode.CONFLICT) {
        setConflict(true);
      } else if (problem.code === ErrorCode.ALREADY_EXISTS && context.success) {
        setTaken(context.data);
      } else {
        setAlert(applyProblem(form, problem));
      }
    }
  });

  const doReload = async () => {
    setReloading(true);
    try {
      await reload();
      setConflict(false);
    } catch (error) {
      setAlert(error instanceof ApiProblem ? error.problem : NO_ANSWER);
    } finally {
      setReloading(false);
    }
  };

  return (
    <Drawer
      open
      onOpenChange={onOpenChange}
      title={t('customer.form.title.edit')}
      dirty={form.formState.isDirty}
      footer={
        <Button
          type="submit"
          form={FORM_ID}
          variant="primary"
          loading={form.formState.isSubmitting}
          data-testid="customer-save"
        >
          {t('common.action.save')}
        </Button>
      }
    >
      <form
        id={FORM_ID}
        noValidate
        className="grid gap-6"
        data-testid="customer-form"
        onSubmit={(event) => void submit(event)}
      >
        {alert === null ? null : <FormAlert problem={alert} />}
        {conflict ? (
          <div
            role="alert"
            data-testid="customer-conflict-banner"
            className="flex flex-col gap-3 rounded-md border border-destructive p-3 text-sm"
          >
            <p className="text-destructive">{t('customer.form.conflict')}</p>
            <div>
              <Button
                loading={reloading}
                onClick={() => void doReload()}
                data-testid="customer-reload"
              >
                {t('customer.form.reload')}
              </Button>
            </div>
          </div>
        ) : null}
        {taken === null ? null : (
          <div
            role="alert"
            data-testid="customer-phone-taken"
            className="flex flex-col gap-3 rounded-md border border-destructive p-3 text-sm"
          >
            <p className="text-destructive">{t('customer.form.phoneTaken')}</p>
            <div>
              <Button
                onClick={() => onOpen(taken.customer_id)}
                data-testid="customer-open-existing"
              >
                {t('customer.form.open')}
              </Button>
            </div>
          </div>
        )}
        <TextField
          form={form}
          name="name"
          label={t('customer.field.name')}
          required
          maxLength={CustomerLimits.NAME_MAX}
        />
        <PhoneField form={form} label={t('customer.field.phone')} />
        <TextField
          form={form}
          name="notes"
          label={t('customer.field.notes')}
          helper={t('customer.field.notesHelp')}
          multiline
          maxLength={CustomerLimits.NOTES_MAX}
        />
      </form>
    </Drawer>
  );
}

export function CustomerEditSheet({ open, ...props }: CustomerEditSheetProps) {
  return open ? <EditSheetBody {...props} /> : null;
}
