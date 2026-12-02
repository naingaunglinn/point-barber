'use client';

import { Minus, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { z } from 'zod';

import { isLocale } from '@point/i18n';
import {
  type MovementResult,
  type Problem,
  type ProductPick,
  type RequestLookupDto,
  type UsageCreate,
  StockLimits,
  localized,
} from '@point/shared';
import { Button, ChoiceGroup, FormAlert, Sheet, TextInput, toast } from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { screenProblem } from '../../lib/pos/problem';
import { lookupRequest } from '../../lib/pos/queries';
import { useMe } from '../../lib/session/use-me';
import { quantityText } from '../../lib/stock/format';
import { useAdjustmentReasons, useUsageActions } from '../../lib/stock/queries';
import { useSavedSubmit } from '../pos/use-saved-submit';

// The usage sheet (add-stock-levels-usage spec "The Usage screen records a bottle in three taps and checks a lost
// reply" · design D9 · D14 · AD-STK-05 · AD-NET-01 / 02 · AD-LAY-06): a bottom sheet with the product, the
// quantity (1 – 99, preset 1) and *Save*; the reason and the note are folded behind "Add reason or note".
// The `Idempotency-Key` is made when the sheet opens and never changes until it closes: with no answer for
// 15 seconds the app shows "Checking whether it was saved…", asks `GET /v1/me/requests/<key>` and offers
// *Retry* with the same key on 404 (`useSavedSubmit`). The first request carries no branch — the server picks
// it (P6-RULE-06); on 422 `branch_required` the sheet asks once for the branch among `branch_ids` and sends
// the same request again with it and the same key. The warnings of the answer come as a toast, never blocking.

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };
const BRANCH_REQUIRED = 'branch_required';

const branchIdsSchema = z.array(z.uuid());
const warningParamsSchema = z.object({
  branch_id: z.uuid(),
  quantity_on_hand: z.int(),
});

export interface UsageSheetProps {
  readonly product: ProductPick;
  readonly onClose: () => void;
}

export function UsageSheet({ product, onClose }: UsageSheetProps) {
  const t = useTranslations('stock.usage');
  const tWarning = useTranslations('stock.warning');
  const tSaved = useTranslations('pos.saved');
  const tCommon = useTranslations('common.action');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const me = useMe().data;
  const actions = useUsageActions();
  const [sheetKey] = useState(() => crypto.randomUUID());
  const [quantity, setQuantity] = useState(1);
  const [details, setDetails] = useState(false);
  const [reasonId, setReasonId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [branchIds, setBranchIds] = useState<readonly string[] | null>(null);
  const [alert, setAlert] = useState<Refusal | null>(null);
  const chosenBranch = useRef<string | null>(null);
  const reasons = useAdjustmentReasons(details);

  const branchName = (id: string) => {
    const branch = me?.branches_in_scope.find((b) => b.id === id);
    return branch === undefined ? id : localized(branch, 'name', locale);
  };

  const finish = async () => {
    await actions.refresh();
    onClose();
  };

  /** The toast of the answer: the warning when there is one, else "Saved" (design D14 — never blocking). */
  const announce = (result: MovementResult) => {
    const productName = localized(result.movement.product, 'name', locale);
    for (const [code, key] of [
      ['negative_stock', 'negative'],
      ['low_stock', 'low'],
    ] as const) {
      const warning = result.warnings.find((w) => w.code === code);
      const params = warningParamsSchema.safeParse(warning?.params);
      if (params.success) {
        toast.warning(
          tWarning(key, {
            product: productName,
            branch: branchName(params.data.branch_id),
            quantity: quantityText(params.data.quantity_on_hand),
          }),
        );
        return;
      }
    }
    toast.success(t('saved'));
  };

  const submit = useSavedSubmit<MovementResult, RequestLookupDto>({
    send: (key) => {
      const body: UsageCreate = {
        product_id: product.id,
        quantity,
        ...(chosenBranch.current === null ? {} : { branch_id: chosenBranch.current }),
        ...(reasonId === null ? {} : { adjustment_reason_id: reasonId }),
        ...(note.trim() === '' ? {} : { note: note.trim() }),
      };
      return actions.record(body, key);
    },
    lookup: lookupRequest,
    onSent: (result) => {
      announce(result);
      void finish();
    },
    onFound: () => {
      toast.success(t('saved'));
      void finish();
    },
    onRefused: (problem) => {
      if (problem instanceof ApiProblem && problem.problem.code === BRANCH_REQUIRED) {
        const ids = branchIdsSchema.safeParse(screenProblem(problem).context?.['branch_ids']);
        if (ids.success && ids.data.length > 0) {
          setAlert(null);
          setBranchIds(ids.data);
          return;
        }
      }
      setAlert(problem instanceof ApiProblem ? problem.problem : NO_ANSWER);
    },
    // A refused tap frees the key; the same sheet keeps its own, so the resend after the branch choice (and
    // any retry of a refusal) is the same request of the same key (AD-NET-01).
    newKey: () => sheetKey,
  });

  const busy = submit.state === 'sending' || submit.state === 'checking';
  const chooseBranch = (id: string) => {
    chosenBranch.current = id;
    setBranchIds(null);
    void submit.submit();
  };
  const reasonOptions = (reasons.data ?? []).map((reason) => ({
    value: reason.id,
    label: localized(reason, 'name', locale),
  }));

  const footer =
    submit.state === 'notSaved' ? (
      <Button variant="primary" onClick={() => void submit.retry()} data-testid="usage-retry">
        {tCommon('retry')}
      </Button>
    ) : (
      <Button
        variant="primary"
        loading={busy}
        disabled={branchIds !== null}
        onClick={() => {
          setAlert(null);
          void submit.submit();
        }}
        data-testid="usage-save"
      >
        {t('save')}
      </Button>
    );

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
      title={t('title')}
      side="bottom"
      footer={footer}
    >
      <div className="grid gap-4" data-testid="usage-sheet">
        {alert === null ? null : <FormAlert problem={alert} data-testid="usage-alert" />}
        {submit.state === 'checking' ? (
          <p role="status" data-testid="usage-checking">
            {tSaved('checking')}
          </p>
        ) : null}
        {submit.state === 'notSaved' ? (
          <p role="status" data-testid="usage-not-saved">
            {tSaved('notSaved')}
          </p>
        ) : null}
        <p className="text-lg font-semibold break-words" data-testid="usage-product">
          {localized(product, 'name', locale)}
        </p>
        <div className="flex items-center gap-3" role="group" aria-label={t('quantity')}>
          <Button
            iconOnly
            aria-label={t('decrease')}
            icon={<Minus />}
            disabled={busy || quantity <= 1}
            onClick={() => setQuantity((value) => value - 1)}
            data-testid="usage-less"
          />
          <span
            className="min-w-10 text-center text-xl font-semibold tabular-nums"
            data-testid="usage-quantity"
          >
            {quantity}
          </span>
          <Button
            iconOnly
            aria-label={t('increase')}
            icon={<Plus />}
            disabled={busy || quantity >= StockLimits.USAGE_QUANTITY_MAX}
            onClick={() => setQuantity((value) => value + 1)}
            data-testid="usage-more"
          />
        </div>
        {branchIds === null ? null : (
          <ChoiceGroup
            label={t('chooseBranch')}
            value={null}
            onChange={chooseBranch}
            options={branchIds.map((id) => ({
              value: id,
              label: branchName(id),
              testId: `usage-branch-${id}`,
            }))}
            data-testid="usage-branches"
          />
        )}
        {details ? (
          <>
            <ChoiceGroup
              label={t('reason')}
              value={reasonId}
              onChange={setReasonId}
              options={reasonOptions}
              searchLabel={t('reasonSearch')}
              data-testid="usage-reason"
            />
            <TextInput
              aria-label={t('note')}
              value={note}
              onChange={setNote}
              multiline
              maxLength={StockLimits.USAGE_NOTE_MAX}
              data-testid="usage-note"
            />
          </>
        ) : (
          <Button variant="ghost" onClick={() => setDetails(true)} data-testid="usage-details">
            {t('addDetails')}
          </Button>
        )}
        <p className="text-sm text-muted-foreground">{t('noUndo')}</p>
      </div>
    </Sheet>
  );
}
