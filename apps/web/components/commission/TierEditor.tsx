'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';

import type { Locale } from '@point/i18n';
import {
  COMMISSION_TIERS_MAX,
  type Mmk,
  type TiersInvalidReason,
  formatMoney,
} from '@point/shared';
import { Button, FormField, MoneyInput, TextInput } from '@point/ui';

import { type TierRow, fromOf, rateCodeOf, violationOf } from '../../lib/commission/form-values';

// The tier editor of a commission plan (add-commission-plans spec "Tier rules…" · AD-PAY-04 · AD-HELP-01 ·
// AD-A11Y-01 · design D9): one row per tier — From, To, Rate % — under a continuous bar. From is never typed:
// it is the end of the row above (0 for the first), so the editor makes no gap and no overlap. The last row
// is "no limit". The rows are judged by `validateTiers` of `@point/shared` — the API's own rules — and the
// first broken rule is worded under the field it concerns (a rate rule under Rate, the others under To) and
// linked to it by `aria-describedby`. At most 10 tiers (COMMISSION_TIERS_MAX). A locked editor (the plan is in
// use) shows the same rows as text, with no control.

export interface TierEditorProps {
  readonly rows: readonly TierRow[];
  readonly onChange: (rows: TierRow[]) => void;
  /** The plan is in use: the tiers are shown, not edited (spec "A plan is in use…"). */
  readonly locked?: boolean;
}

const RATE_REASONS: readonly TiersInvalidReason[] = ['rate_out_of_range', 'rate_decimals'];

/** The continuous bar: one segment per tier, side by side — decoration; the rows carry the same facts. */
function TierBar({ rows }: Readonly<{ rows: readonly TierRow[] }>) {
  const t = useTranslations('commission.tier');
  const locale = useLocale() as Locale;
  const money = (amount: Mmk, unit: boolean) =>
    formatMoney(amount, { locale, profile: 'app', unit });
  return (
    <div
      className="flex overflow-hidden rounded-md border border-border"
      aria-hidden="true"
      data-testid="tier-bar"
    >
      {rows.map((row, index) => (
        <div
          // eslint-disable-next-line react/no-array-index-key -- rows have no id; their order is their identity
          key={index}
          className="flex min-w-0 flex-1 flex-col gap-0.5 border-s border-border bg-muted p-2 text-sm first:border-s-0"
          data-testid="tier-bar-segment"
        >
          <span className="font-semibold">{`${row.rate === '' ? '–' : row.rate} %`}</span>
          <span className="break-words text-muted-foreground">
            {`${money(fromOf(rows, index), false)} – ${row.to === null ? t('noLimit') : money(row.to, true)}`}
          </span>
        </div>
      ))}
    </div>
  );
}

export function TierEditor({ rows, onChange, locked = false }: TierEditorProps) {
  const t = useTranslations('commission.tier');
  const tReason = useTranslations('commission.tiersReason');
  const tError = useTranslations('error');
  const locale = useLocale() as Locale;
  const root = useRef<HTMLDivElement>(null);
  const count = useRef(rows.length);
  const violation = violationOf(rows);

  // A new row takes the focus (its Rate), so a keyboard user types on (AD-A11Y-01).
  useEffect(() => {
    if (rows.length > count.current) {
      root.current
        ?.querySelector<HTMLInputElement>(`[data-testid="tier-rate-${rows.length - 1}"]`)
        ?.focus();
    }
    count.current = rows.length;
  }, [rows.length]);

  const set = (index: number, change: Partial<TierRow>) =>
    onChange(rows.map((row, at) => (at === index ? { ...row, ...change } : row)));
  const add = () => onChange([...rows, { to: null, rate: '' }]);
  // The last row stays "no limit": removing it frees the one above to take its place.
  const remove = (index: number) => {
    const next = rows.filter((_, at) => at !== index);
    const last = next.length - 1;
    onChange(next.map((row, at) => (at === last ? { ...row, to: null } : row)));
  };

  if (locked) {
    return (
      <div className="grid gap-3" data-testid="tier-editor-locked">
        <TierBar rows={rows} />
        <ol className="grid gap-1">
          {rows.map((row, index) => (
            <li
              // eslint-disable-next-line react/no-array-index-key -- rows have no id; their order is their identity
              key={index}
              data-testid="tier-row-locked"
            >
              {`${t('row', { n: index + 1 })}: ${formatMoney(fromOf(rows, index), { locale, profile: 'app', unit: false })} – ${row.to === null ? t('noLimit') : formatMoney(row.to, { locale, profile: 'app' })} · ${row.rate} %`}
            </li>
          ))}
        </ol>
      </div>
    );
  }

  return (
    <div className="grid gap-4" ref={root} data-testid="tier-editor">
      <TierBar rows={rows} />
      <ol className="grid gap-4">
        {rows.map((row, index) => {
          const last = index === rows.length - 1;
          const broken =
            violation !== null && violation.tier_order === index + 1 ? violation : null;
          const rateRule = broken !== null && RATE_REASONS.includes(broken.reason);
          const rateCode = rateCodeOf(row.rate);
          const toError =
            broken !== null && !rateRule
              ? { code: broken.reason, message: tReason(broken.reason) }
              : undefined;
          const rateError = rateRule
            ? { code: broken.reason, message: tReason(broken.reason) }
            : rateCode === null
              ? undefined
              : { code: rateCode, message: tError(rateCode) };
          return (
            <li
              // eslint-disable-next-line react/no-array-index-key -- rows have no id; their order is their identity
              key={index}
              role="group"
              aria-label={t('row', { n: index + 1 })}
              className="grid gap-3 rounded-md border border-border p-3 md:grid-cols-[1fr_1fr_1fr_auto] md:items-start"
              data-testid={`tier-row-${index}`}
            >
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-semibold">{t('from')}</span>
                <output className="font-numeric min-h-10 py-2" data-testid={`tier-from-${index}`}>
                  {formatMoney(fromOf(rows, index), { locale, profile: 'app', unit: false })}
                </output>
              </div>
              {last ? (
                <div className="flex flex-col gap-1.5">
                  <span className="text-sm font-semibold">{t('to')}</span>
                  <output className="min-h-10 py-2" data-testid={`tier-to-${index}`}>
                    {t('noLimit')}
                  </output>
                </div>
              ) : (
                <FormField label={t('to')} {...(toError === undefined ? {} : { error: toError })}>
                  {(control) => (
                    <MoneyInput
                      {...control}
                      value={row.to}
                      onChange={(to) => set(index, { to })}
                      lakhHelper={false}
                    />
                  )}
                </FormField>
              )}
              <FormField
                label={t('rate')}
                required
                {...(rateError === undefined ? {} : { error: rateError })}
              >
                {(control) => (
                  <TextInput
                    {...control}
                    value={row.rate}
                    onChange={(rate) => set(index, { rate })}
                    inputMode="decimal"
                    maxLength={8}
                    data-testid={`tier-rate-${index}`}
                  />
                )}
              </FormField>
              {rows.length > 1 ? (
                <Button
                  aria-label={`${t('remove')} — ${t('row', { n: index + 1 })}`}
                  onClick={() => remove(index)}
                  data-testid={`tier-remove-${index}`}
                >
                  <Trash2 aria-hidden className="size-5" />
                </Button>
              ) : null}
            </li>
          );
        })}
      </ol>
      {rows.length >= COMMISSION_TIERS_MAX ? (
        <p className="text-sm text-muted-foreground" data-testid="tier-max">
          {t('max')}
        </p>
      ) : (
        <div>
          <Button onClick={add} data-testid="tier-add">
            <Plus aria-hidden className="size-5" />
            {t('add')}
          </Button>
        </div>
      )}
    </div>
  );
}
