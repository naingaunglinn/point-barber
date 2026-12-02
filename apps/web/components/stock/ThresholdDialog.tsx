'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useId, useState } from 'react';

import { isLocale } from '@point/i18n';
import { ErrorCode, type Problem, type StockLevel, localized } from '@point/shared';
import { Button, Dialog, FormAlert, FormField, Switch, TextInput, toast } from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { useSetThreshold } from '../../lib/stock/queries';

// *Set threshold* (add-stock-levels-usage spec "A branch's manager overrides the low-stock threshold" ·
// design D14 · AD-FORM-01 / 02 / 04 · AD-RT-02): a whole number ≥ 0, or "Use product default" (null). The
// row's `updated_at` goes as `expected_updated_at` (null when the row has none yet); a 409 `conflict` shows
// the alert with Reload, which closes the dialog so the list — loaded again — shows the other person's value.

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };
const WHOLE_NUMBER = /^\d{1,9}$/;

export interface ThresholdDialogProps {
  readonly level: StockLevel;
  readonly onClose: () => void;
}

export function ThresholdDialog({ level, onClose }: ThresholdDialogProps) {
  const t = useTranslations('stock.threshold');
  const tCommon = useTranslations('common.action');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const switchLabel = useId();
  const save = useSetThreshold();
  const [useDefault, setUseDefault] = useState(level.low_stock_threshold === null);
  const [text, setText] = useState(
    level.low_stock_threshold === null ? '' : String(level.low_stock_threshold),
  );
  const [invalid, setInvalid] = useState(false);
  const [alert, setAlert] = useState<Refusal | null>(null);

  const submit = async () => {
    if (!useDefault && !WHOLE_NUMBER.test(text.trim())) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setAlert(null);
    try {
      await save.mutateAsync({
        branchId: level.branch_id,
        productId: level.product.id,
        body: {
          low_stock_threshold: useDefault ? null : Number(text.trim()),
          expected_updated_at: level.updated_at,
        },
      });
      toast.success(t('save'));
      onClose();
    } catch (error) {
      setAlert(error instanceof ApiProblem ? error.problem : NO_ANSWER);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('title')}
      description={localized(level.product, 'name', locale)}
      footer={
        <>
          <Button onClick={onClose}>{tCommon('cancel')}</Button>
          <Button
            variant="primary"
            loading={save.isPending}
            onClick={() => void submit()}
            data-testid="threshold-save"
          >
            {t('save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4" data-testid="threshold-dialog">
        {alert === null ? null : (
          <div className="grid gap-2">
            <FormAlert problem={alert} data-testid="threshold-alert" />
            {alert.code === ErrorCode.CONFLICT ? (
              <Button onClick={onClose} data-testid="threshold-reload">
                {t('reload')}
              </Button>
            ) : null}
          </div>
        )}
        <div className="flex items-center gap-2">
          <Switch
            checked={useDefault}
            onChange={setUseDefault}
            aria-labelledby={switchLabel}
            data-testid="threshold-default"
          />
          <span id={switchLabel} className="text-sm">
            {t('useDefault')}
          </span>
        </div>
        <FormField
          label={t('label')}
          {...(invalid ? { error: { code: 'invalid_type' } } : {})}
        >
          {(control) => (
            <TextInput
              {...control}
              value={text}
              onChange={setText}
              inputMode="numeric"
              disabled={useDefault}
            />
          )}
        </FormField>
      </div>
    </Dialog>
  );
}
