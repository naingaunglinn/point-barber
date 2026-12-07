'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useRef, useState, type FormEvent } from 'react';

import { isLocale } from '@point/i18n';
import { CountLimits, type CountItem, type StockCount, localized } from '@point/shared';
import { Button, ChoiceGroup, DataText, FormField, TextInput } from '@point/ui';

import { countKeys } from '../../lib/counts/count.keys';
import { LineQueue } from '../../lib/counts/line-queue';
import { type Refusal, refusalOf } from '../../lib/counts/problem';
import { useUpdateCountItems } from '../../lib/counts/queries';
import { useAdjustmentReasons, useProductCategories } from '../../lib/stock/queries';

// The count step of /stock/counts/[id] (add-stock-counts spec "The count screen is a blind entry step" · design D13
// · AD-STK-05 · AD-LAY-06 · AD-FORM-04 · AD-FORM-14 · task 6.4 · CN5 ★): the progress "18 / 24 counted", the lines
// grouped by category, each a numeric field that starts empty and shows no system quantity (owner D8 — this file
// never reads `expected_quantity` or `difference_quantity`), and behind "Add reason or note" the line's reason (an
// ACTIVE reason: radio buttons up to 7, a searchable list from 8) and note. A line is saved when its field loses
// focus or Enter is pressed — one PATCH with that line only; one request per line in flight, a newer value waits
// for it (`LineQueue`). A failed save keeps the typed value with the message under the field; nothing is
// optimistic, so a saved value shows when the answer arrives.

/** What one save changes of a line: a member left out keeps the stored value. */
interface LineChange {
  readonly counted_quantity?: number | null;
  readonly adjustment_reason_id?: string | null;
  readonly note?: string | null;
}

const DIGITS = /^\d+$/;

export interface CountEntryProps {
  readonly count: StockCount;
  /** A refusal that means the count is no longer open: the page loads it again and shows its lock. */
  readonly onStale: () => void;
}

/** The ids of the categories as the lines come, each group with its lines (the API orders them — D5). */
function groupsOf(items: readonly CountItem[]) {
  const groups: { categoryId: string; items: CountItem[] }[] = [];
  for (const item of items) {
    const last = groups.at(-1);
    if (last?.categoryId === item.product.category_id) last.items.push(item);
    else groups.push({ categoryId: item.product.category_id, items: [item] });
  }
  return groups;
}

export function CountEntry({ count, onStale }: CountEntryProps) {
  const t = useTranslations('stock.counts');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const client = useQueryClient();
  const update = useUpdateCountItems(count.id);
  const categories = useProductCategories().data ?? [];

  // One queue for the page: it reads the stored line at send time, because a change of a reason or a note must
  // carry the line's quantity (`counted_quantity` is required by the request, null would uncount the line).
  const [queue] = useState(
    () =>
      new LineQueue<LineChange>(
        async (itemId, change) => {
          const stored = client
            .getQueryData<StockCount>(countKeys.one(count.id))
            ?.items.find((item) => item.id === itemId);
          await update.mutateAsync({
            items: [
              {
                item_id: itemId,
                counted_quantity:
                  change.counted_quantity !== undefined
                    ? change.counted_quantity
                    : (stored?.counted_quantity ?? null),
                ...(change.adjustment_reason_id === undefined
                  ? {}
                  : { adjustment_reason_id: change.adjustment_reason_id }),
                ...(change.note === undefined ? {} : { note: change.note }),
              },
            ],
          });
        },
        (older, newer) => ({ ...older, ...newer }),
      ),
  );

  const save = async (itemId: string, change: LineChange): Promise<Refusal | null> => {
    try {
      await queue.submit(itemId, change);
      return null;
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal.code === 'invalid_transition' || refusal.code === 'not_found') onStale();
      return refusal;
    }
  };

  return (
    <section className="grid gap-4" aria-labelledby="count-progress" data-testid="count-entry">
      <div className="grid gap-1">
        <p
          id="count-progress"
          className="text-lg font-semibold tabular-nums"
          role="status"
          data-testid="count-progress"
        >
          {t('progress', { counted: count.progress.counted, total: count.progress.total })}
        </p>
        <p className="text-sm text-muted-foreground">{t('blindHint')}</p>
      </div>
      {groupsOf(count.items).map((group) => {
        const category = categories.find((other) => other.id === group.categoryId);
        return (
          <section
            key={group.categoryId}
            className="grid gap-2"
            data-testid={`count-group-${group.categoryId}`}
          >
            {category === undefined ? null : (
              <h2 className="text-base font-semibold">
                <DataText>{localized(category, 'name', locale)}</DataText>
              </h2>
            )}
            <ul className="grid divide-y divide-border rounded-md border border-border">
              {group.items.map((item) => (
                <CountLine key={item.id} item={item} save={save} />
              ))}
            </ul>
          </section>
        );
      })}
    </section>
  );
}

function CountLine({
  item,
  save,
}: Readonly<{
  item: CountItem;
  save: (itemId: string, change: LineChange) => Promise<Refusal | null>;
}>) {
  const t = useTranslations('stock.counts');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const [draft, setDraft] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState<string | null>(null);
  const [details, setDetails] = useState(item.adjustment_reason !== null || item.note !== null);
  const [error, setError] = useState<Refusal | null>(null);
  // The value last sent for this line and the number of the save that sent it, so a second blur with the same
  // text sends nothing and the end of an older save does not clear the state of a newer one.
  const sent = useRef<{ value: number | null; id: number } | null>(null);
  const serial = useRef(0);
  const reasons = useAdjustmentReasons(details);

  const stored = item.counted_quantity === null ? '' : String(item.counted_quantity);
  const shown = draft ?? stored;

  const run = async (change: LineChange, mark?: number | null) => {
    serial.current += 1;
    const id = serial.current;
    setError(null);
    if (mark !== undefined) sent.current = { value: mark, id };
    const refusal = await save(item.id, change);
    if (sent.current?.id === id) sent.current = null;
    if (refusal === null) return true;
    setError(refusal);
    return false;
  };

  const commitQuantity = async () => {
    if (draft === null) return;
    const text = draft.trim();
    let value: number | null = null;
    if (text !== '') {
      if (!DIGITS.test(text)) {
        setError({ code: 'invalid_type', request_id: '' });
        return;
      }
      value = Number(text);
      if (value > CountLimits.QUANTITY_MAX) {
        setError({
          code: 'too_big',
          request_id: '',
          context: { maximum: CountLimits.QUANTITY_MAX },
        });
        return;
      }
    }
    const baseline = sent.current === null ? item.counted_quantity : sent.current.value;
    if (value === baseline) {
      if (sent.current === null) setDraft(null);
      setError(null);
      return;
    }
    const done = await run({ counted_quantity: value }, value);
    if (done) setDraft((now) => (now === draft ? null : now));
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void commitQuantity();
    // Enter moves on to the next line's field, as a counter walks along the shelf.
    const fields = event.currentTarget
      .closest('[data-testid="count-entry"]')
      ?.querySelectorAll<HTMLInputElement>('input[data-testid^="count-quantity-"]');
    const list = fields === undefined ? [] : Array.from(fields);
    const at = list.findIndex((field) => field === event.currentTarget.querySelector('input'));
    list[at + 1]?.focus();
  };

  const commitNote = async () => {
    if (noteDraft === null) return;
    const text = noteDraft.trim();
    const next = text === '' ? null : text;
    if (next === item.note) {
      setNoteDraft(null);
      return;
    }
    const done = await run({ note: next });
    if (done) setNoteDraft((now) => (now === noteDraft ? null : now));
  };

  const options = (reasons.data ?? []).map((reason) => ({
    value: reason.id,
    label: localized(reason, 'name', locale),
    testId: `count-reason-${item.id}-${reason.id}`,
  }));
  const kept = item.adjustment_reason;
  if (kept !== null && !options.some((option) => option.value === kept.id)) {
    options.push({
      value: kept.id,
      label: localized(kept, 'name', locale),
      testId: `count-reason-${item.id}-${kept.id}`,
    });
  }

  return (
    <li className="grid gap-2 p-3" data-testid={`count-line-${item.id}`}>
      <form onSubmit={onSubmit} noValidate>
        <FormField
          label={localized(item.product, 'name', locale)}
          {...(item.product.sku === null ? {} : { helper: item.product.sku })}
          {...(error === null ? {} : { error: errorOf(error) })}
        >
          {(control) => (
            <TextInput
              {...control}
              value={shown}
              onChange={(text) => {
                setDraft(text);
                setError(null);
              }}
              onBlur={() => void commitQuantity()}
              inputMode="numeric"
              autoComplete="off"
              data-testid={`count-quantity-${item.id}`}
            />
          )}
        </FormField>
      </form>
      <div>
        <Button
          onClick={() => setDetails((open) => !open)}
          aria-expanded={details}
          data-testid={`count-details-${item.id}`}
        >
          {t('line.addNote')}
        </Button>
      </div>
      {details ? (
        <div className="grid gap-3" data-testid={`count-details-panel-${item.id}`}>
          <ChoiceGroup
            label={t('line.reason')}
            value={item.adjustment_reason?.id ?? null}
            onChange={(id) => void run({ adjustment_reason_id: id })}
            options={options}
            searchLabel={t('line.reasonSearch')}
            data-testid={`count-reason-${item.id}`}
          />
          {item.adjustment_reason === null ? null : (
            <div>
              <Button
                onClick={() => void run({ adjustment_reason_id: null })}
                data-testid={`count-reason-clear-${item.id}`}
              >
                {t('line.clearReason')}
              </Button>
            </div>
          )}
          <FormField label={t('line.note')}>
            {(control) => (
              <TextInput
                {...control}
                value={noteDraft ?? item.note ?? ''}
                onChange={setNoteDraft}
                onBlur={() => void commitNote()}
                multiline
                maxLength={CountLimits.NOTE_MAX}
                data-testid={`count-note-${item.id}`}
              />
            )}
          </FormField>
        </div>
      ) : null}
    </li>
  );
}

/** The field message of a refusal: `too_big` names its maximum. */
function errorOf(refusal: Refusal) {
  const maximum = refusal.context?.['maximum'];
  return {
    code: refusal.code,
    ...(typeof maximum === 'number' ? { params: { maximum } } : {}),
  };
}
