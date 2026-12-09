'use client';

import { useLocale, useTranslations } from 'next-intl';

import { isLocale } from '@point/i18n';
import { localized } from '@point/shared';
import { Button, DataText, Skeleton } from '@point/ui';

import { type FilterDef } from '../../lib/reports/config';
import { ChipToggle } from '../stock/ChipToggle';
import {
  type FilterOption,
  useCategoryOptions,
  useDiscountCodeOptions,
  useEmployeeOptions,
  usePaymentMethodOptions,
  useProductOptions,
} from '../../lib/reports/options';

// The report's own filters, in a drawer (add-reports-sales spec "The report screen follows one layout" · AD-RPT-01 ·
// design D14): one group of chips per filter — the employees of ② and ④, the discount codes of ④ — each a
// multi-choice that sends its parameter once per choice. A change applies at once (the screen's query follows).

function Group({
  def,
  options,
  chosen,
  onToggle,
}: Readonly<{
  def: FilterDef;
  options: readonly FilterOption[];
  chosen: readonly string[];
  onToggle: (id: string) => void;
}>) {
  const t = useTranslations('reports.filter');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  return (
    <fieldset className="grid gap-2" data-testid={`report-filter-${def.param}`}>
      <legend className="text-sm font-semibold">{t(def.label ?? def.param)}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <ChipToggle
            key={option.id}
            pressed={chosen.includes(option.id)}
            onPress={() => onToggle(option.id)}
          >
            <DataText>{localized(option, 'name', locale)}</DataText>
          </ChipToggle>
        ))}
      </div>
    </fieldset>
  );
}

export function ReportFilters({
  defs,
  values,
  onChange,
}: Readonly<{
  defs: readonly FilterDef[];
  values: Readonly<Record<string, readonly string[]>>;
  onChange: (values: Readonly<Record<string, readonly string[]>>) => void;
}>) {
  const tAction = useTranslations('common.action');
  const employees = useEmployeeOptions(defs.some((def) => def.source === 'employees'));
  const codes = useDiscountCodeOptions(defs.some((def) => def.source === 'discount_codes'));
  const methods = usePaymentMethodOptions(defs.some((def) => def.source === 'payment_methods'));
  const products = useProductOptions(defs.some((def) => def.source === 'products'));
  const categories = useCategoryOptions(defs.some((def) => def.source === 'categories'));
  const tChoice = useTranslations('reports.choice');
  const toggle = (def: FilterDef, id: string) => {
    const param = def.param;
    const current = values[param] ?? [];
    const next = current.includes(id)
      ? current.filter((value) => value !== id)
      : def.single === true
        ? [id]
        : [...current, id];
    const rest = Object.fromEntries(Object.entries(values).filter(([key]) => key !== param));
    onChange(next.length === 0 ? rest : { ...rest, [param]: next });
  };
  return (
    <div className="grid gap-4" data-testid="report-filter-drawer">
      {defs.map((def) => {
        const fixed = (def.choices ?? []).map((choice) => ({
          id: choice.value,
          name_mm: (tChoice as unknown as (key: string) => string)(choice.labelKey),
          name_en: (tChoice as unknown as (key: string) => string)(choice.labelKey),
        }));
        const query =
          def.source === 'employees'
            ? employees
            : def.source === 'discount_codes'
              ? codes
              : def.source === 'payment_methods'
                ? methods
                : def.source === 'products'
                  ? products
                  : categories;
        const options = def.source === 'choices' ? fixed : query.data;
        return options === undefined ? (
          <Skeleton key={def.param} shape="card" />
        ) : (
          <Group
            key={def.param}
            def={def}
            options={options}
            chosen={values[def.param] ?? []}
            onToggle={(id) => toggle(def, id)}
          />
        );
      })}
      {Object.keys(values).length === 0 ? null : (
        <Button variant="ghost" onClick={() => onChange({})}>
          {tAction('clearAll')}
        </Button>
      )}
    </div>
  );
}
