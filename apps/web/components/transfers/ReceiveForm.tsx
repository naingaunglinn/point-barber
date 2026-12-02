'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';

import { isLocale } from '@point/i18n';
import {
  type Problem,
  type StockTransfer,
  type TransferReceive,
  ErrorCode,
  TransferLimits,
  localized,
} from '@point/shared';
import {
  Button,
  DataText,
  FlagChip,
  FormAlert,
  FormField,
  TextInput,
  applyProblem,
  fieldErrorOf,
  toast,
  useAppForm,
  useTextField,
} from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import {
  type ReceiveFormValues,
  differenceOf,
  receiveFormSchema,
  receiveValuesOf,
} from '../../lib/transfers/form-values';
import { transferKeys } from '../../lib/transfers/transfer.keys';
import { useReceiveTransfer } from '../../lib/transfers/queries';
import { useWarningSentences } from '../../lib/transfers/warnings';

// The receive form (add-stock-transfers spec "The receive form starts from the sent quantities" · AD-STK-04 ·
// AD-RSN-02 · AD-CMP-05 · design D7 · D11 · task 6.5): one row per line, the quantity prefilled with what was
// sent; when the typed quantity differs a reason field appears under the line with a live "Short N" / "Over N"
// flag, and the reason is required (400 `reason_required` lands at the line's field); there is no note for the
// whole receipt. **Receive** sends every line once, with no confirmation (AD-CONF-01 lists send, not receive),
// and shows the warnings of the answer.

const ACTION_BAR =
  'sticky bottom-[calc(--spacing(14)+1px+env(safe-area-inset-bottom))] z-10 flex items-center gap-2 border-t border-border bg-background py-3 md:bottom-0 md:justify-end';

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };
type Form = ReturnType<typeof useAppForm<ReceiveFormValues, TransferReceive>>;

function Row({
  form,
  index,
  transfer,
}: Readonly<{ form: Form; index: number; transfer: StockTransfer }>) {
  const t = useTranslations('transfers');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const item = transfer.items[index];
  const quantity = useTextField(form, `items.${index}.quantity_received`);
  const reason = useTextField(form, `items.${index}.difference_reason`);
  const difference = item === undefined ? null : differenceOf(quantity.value, item.quantity_sent);
  if (item === undefined) return null;
  return (
    <li
      className="grid gap-3 rounded-md border border-border p-3"
      data-testid={`receive-line-${item.id}`}
    >
      <div className="grid gap-3 md:grid-cols-[1fr_6rem_10rem] md:items-start">
        <div className="grid min-w-0 gap-0.5">
          <span className="font-semibold break-words">
            <DataText>{localized(item.product, 'name', locale)}</DataText>
          </span>
          {item.product.sku === null ? null : (
            <span className="text-sm text-muted-foreground">
              <DataText>{item.product.sku}</DataText>
            </span>
          )}
        </div>
        <p className="grid gap-0.5 md:text-end">
          <span className="text-sm text-muted-foreground">{t('field.sent')}</span>
          <span className="tabular-nums font-semibold">{item.quantity_sent}</span>
        </p>
        <FormField
          label={t('field.received')}
          required
          error={fieldErrorOf(form.formState.errors, `items.${index}.quantity_received`)}
        >
          {(control) => (
            <TextInput
              {...control}
              {...quantity}
              inputMode="numeric"
              data-testid={`receive-quantity-${item.id}`}
            />
          )}
        </FormField>
      </div>
      {difference === null || difference === 0 ? null : (
        <div className="grid gap-2" data-testid={`receive-difference-${item.id}`}>
          <div>
            {difference < 0 ? (
              <FlagChip flag="transfer_short" count={-difference} />
            ) : (
              <FlagChip flag="transfer_over" count={difference} />
            )}
          </div>
          <FormField
            label={t('receive.reason')}
            required
            error={fieldErrorOf(form.formState.errors, `items.${index}.difference_reason`)}
          >
            {(control) => (
              <TextInput
                {...control}
                {...reason}
                multiline
                maxLength={TransferLimits.DIFFERENCE_REASON_MAX}
                data-testid={`receive-reason-${item.id}`}
              />
            )}
          </FormField>
        </div>
      )}
    </li>
  );
}

export function ReceiveForm({ transfer }: Readonly<{ transfer: StockTransfer }>) {
  const t = useTranslations('transfers');
  const client = useQueryClient();
  const receive = useReceiveTransfer(transfer.id);
  const sentences = useWarningSentences();
  const [alert, setAlert] = useState<Refusal | null>(null);
  const schema = useMemo(() => receiveFormSchema(transfer.items), [transfer.items]);
  const form = useAppForm<ReceiveFormValues, TransferReceive>(schema, {
    defaultValues: receiveValuesOf(transfer),
  });

  const submit = form.handleSubmit(async (body) => {
    setAlert(null);
    try {
      const received = await receive.mutateAsync(body);
      toast.success([t('toast.received'), ...sentences(received)].join(' '));
    } catch (error) {
      if (!(error instanceof ApiProblem)) {
        setAlert(NO_ANSWER);
        return;
      }
      setAlert(applyProblem(form, error.problem));
      // A state the screen did not know (received by someone else, cancelled): read the transfer again.
      if (error.problem.code === ErrorCode.INVALID_TRANSITION) {
        await client.invalidateQueries({ queryKey: transferKeys.one(transfer.id) });
      }
    }
  });

  return (
    <form
      noValidate
      className="grid gap-4"
      data-testid="receive-form"
      onSubmit={(event) => void submit(event)}
    >
      {alert === null ? null : <FormAlert problem={alert} data-testid="receive-alert" />}
      <ul className="grid gap-2">
        {transfer.items.map((item, index) => (
          <Row key={item.id} form={form} index={index} transfer={transfer} />
        ))}
      </ul>
      <div className={ACTION_BAR}>
        <Button
          type="submit"
          variant="primary"
          loading={form.formState.isSubmitting}
          data-testid="receive-submit"
        >
          {t('receive.action')}
        </Button>
      </div>
    </form>
  );
}
