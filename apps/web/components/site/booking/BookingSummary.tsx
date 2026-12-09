'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import type { Locale } from '@point/i18n';
import { formatDuration, formatMoney, moneyFromWire } from '@point/shared';
import { Button, Sheet, useFormat } from '@point/ui';

// The summary of the booking modal (FE-BK-13 · FE-FMT-01 · design D12): a column on the right from 768 px with the
// branch, the chosen services as a connected list, the barber, the date and time, the total and the primary
// *Continue* button; below 768 px a sticky bar "<n> services · <duration> · <total> · Continue" whose text opens the
// full summary as a sheet. *Continue* is disabled until the step is complete, with the missing item named. The
// rows come from the steps (B2 – B3) as a plain view model, so this file knows no endpoint.
export interface SummaryLine {
  readonly id: string;
  readonly name: string;
  /** The option label, e.g. "Brown · Short". */
  readonly detail?: string;
  readonly durationMinutes: number;
  readonly priceAmount: number;
}

/** The rows a summary can change (FE-BK-03): each has *Change*, which jumps to the step. */
export type SummaryRow = 'branch' | 'services' | 'barber' | 'time';

export interface BookingSummaryModel {
  readonly branchName: string | null;
  readonly lines: readonly SummaryLine[];
  readonly barberName: string | null;
  /** The chosen date and time, already formatted ("Mon 05/Oct/2026 · 3:00 – 3:30 PM"). */
  readonly whenText: string | null;
  readonly transportFeeAmount: number | null;
  readonly totalAmount: number;
  readonly durationMinutes: number;
}

export interface BookingSummaryProps {
  readonly locale: Locale;
  readonly model: BookingSummaryModel;
  /** The item the current step still needs, or null when *Continue* is allowed. */
  readonly missing: 'branch' | 'services' | 'barber' | 'time' | 'details' | null;
  readonly continueLabel?: string;
  readonly continuing?: boolean;
  readonly onContinue: () => void;
  readonly onChange: (row: SummaryRow) => void;
}

function Rows({
  locale,
  model,
  onChange,
}: Readonly<Pick<BookingSummaryProps, 'locale' | 'model' | 'onChange'>>) {
  const t = useTranslations('book.summary');
  const format = useFormat('BookingSummary');
  const money = (amount: number) => formatMoney(moneyFromWire(amount), format);
  const row = (key: SummaryRow, label: string, value: string | null) => (
    <div className="flex items-start justify-between gap-3 py-2" data-slot={`summary-${key}`}>
      <div className="min-w-0">
        <dt className="text-sm text-muted-foreground">{label}</dt>
        <dd className="text-base font-semibold">{value}</dd>
      </div>
      <Button variant="ghost" onClick={() => onChange(key)}>
        {t('change')}
      </Button>
    </div>
  );
  return (
    <dl className="flex flex-col divide-y divide-border">
      {model.branchName === null ? null : row('branch', t('branch'), model.branchName)}
      {model.lines.length === 0 ? null : (
        <div className="py-2" data-slot="summary-services">
          <div className="flex items-start justify-between gap-3">
            <dt className="text-sm text-muted-foreground">{t('services')}</dt>
            <Button variant="ghost" onClick={() => onChange('services')}>
              {t('change')}
            </Button>
          </div>
          <dd>
            <ul className="flex flex-col gap-1 border-l-2 border-border pl-3">
              {model.lines.map((line) => (
                <li key={line.id} className="flex justify-between gap-3 text-base">
                  <span>
                    {line.name}
                    {line.detail === undefined ? null : (
                      <span className="block text-sm text-muted-foreground">{line.detail}</span>
                    )}
                  </span>
                  <span className="font-numeric">{money(line.priceAmount)}</span>
                </li>
              ))}
            </ul>
          </dd>
        </div>
      )}
      {model.barberName === null ? null : row('barber', t('barber'), model.barberName)}
      {model.whenText === null ? null : row('time', t('when'), model.whenText)}
      {model.transportFeeAmount === null ? null : (
        <div className="flex justify-between gap-3 py-2 text-base" data-slot="summary-transport">
          <dt>{t('transport')}</dt>
          <dd className="font-numeric">{money(model.transportFeeAmount)}</dd>
        </div>
      )}
      <div className="flex justify-between gap-3 py-2 text-lg font-bold" data-slot="summary-total">
        <dt>{t('total')}</dt>
        <dd className="font-numeric">
          {money(model.totalAmount)}
          {model.durationMinutes > 0 ? (
            <span className="block text-right text-sm font-normal text-muted-foreground">
              {formatDuration(model.durationMinutes, { locale })}
            </span>
          ) : null}
        </dd>
      </div>
      {model.transportFeeAmount === null ? null : (
        <div className="py-2" data-slot="summary-transport-note">
          <dd className="text-sm text-muted-foreground">
            {t('transportNote', { fee: money(model.transportFeeAmount) })}
          </dd>
        </div>
      )}
    </dl>
  );
}

function ContinueButton({
  missing,
  label,
  continuing,
  onContinue,
}: Readonly<
  Pick<BookingSummaryProps, 'missing' | 'continuing' | 'onContinue'> & { label?: string }
>) {
  const t = useTranslations('book');
  return (
    <Button
      variant="primary"
      fullWidth
      loading={continuing === true}
      {...(missing === null ? {} : { disabledReason: t(`missing.${missing}`) })}
      onClick={onContinue}
    >
      {label ?? t('continue')}
    </Button>
  );
}

/** The right-hand column (from 768 px). */
export function SummaryPanel(props: Readonly<BookingSummaryProps>) {
  const { locale, model, missing, continueLabel, continuing, onContinue, onChange } = props;
  const t = useTranslations('book.summary');
  const empty = model.lines.length === 0 && model.branchName === null;
  return (
    <aside
      aria-label={t('title')}
      data-slot="booking-summary"
      className="hidden flex-col gap-3 md:flex"
    >
      <h2 className="text-lg font-bold">{t('title')}</h2>
      {empty ? (
        <p className="text-base text-muted-foreground">{t('empty')}</p>
      ) : (
        <Rows locale={locale} model={model} onChange={onChange} />
      )}
      <ContinueButton
        missing={missing}
        label={continueLabel}
        continuing={continuing}
        onContinue={onContinue}
      />
    </aside>
  );
}

/** The sticky bar below 768 px; its text opens the full summary as a sheet. */
export function SummaryBar(props: Readonly<BookingSummaryProps>) {
  const { locale, model, missing, continueLabel, continuing, onContinue, onChange } = props;
  const t = useTranslations('book.summary');
  const format = useFormat('BookingSummary');
  const [open, setOpen] = useState(false);
  return (
    <div
      data-slot="booking-summary-bar"
      className="flex shrink-0 items-start gap-3 border-t border-border bg-background px-4 py-3 md:hidden"
    >
      <div className="min-w-0 flex-1">
        <Button variant="ghost" fullWidth aria-label={t('show')} onClick={() => setOpen(true)}>
          {t(model.lines.length === 1 ? 'barOne' : 'barMany', {
            count: model.lines.length,
            duration: formatDuration(model.durationMinutes, { locale }),
            total: formatMoney(moneyFromWire(model.totalAmount), format),
          })}
        </Button>
      </div>
      <div className="w-40 shrink-0">
        <ContinueButton
          missing={missing}
          label={continueLabel}
          continuing={continuing}
          onContinue={onContinue}
        />
      </div>
      <Sheet open={open} onOpenChange={setOpen} title={t('title')} side="bottom">
        <Rows
          locale={locale}
          model={model}
          onChange={(row) => {
            setOpen(false);
            onChange(row);
          }}
        />
      </Sheet>
    </div>
  );
}
