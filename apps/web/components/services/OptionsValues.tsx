'use client';

import { useLocale, useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import type { OptionsViewDto } from '@point/shared';
import { DataText } from '@point/ui';

// The Options tab as text, for a caller without `service.update` at company scope and for an archived service
// (add-option-services spec "The Options tab …": the manager sees the names as text, no input, no save button ·
// ADR-012 · AD-PERM-02 · AD-DET-03). Each name in the UI language, the Myanmar name beside an English one.

const nameOf = (row: { name_mm: string; name_en: string | null }, locale: Locale) =>
  locale === 'en' && row.name_en !== null && row.name_en.trim() !== '' ? row.name_en : row.name_mm;

function Name({
  row,
  locale,
}: Readonly<{ row: { name_mm: string; name_en: string | null }; locale: Locale }>) {
  const primary = nameOf(row, locale);
  return (
    <>
      <DataText>{primary}</DataText>
      {primary !== row.name_mm && (
        <span className="text-sm text-muted-foreground">
          {' '}
          · <DataText>{row.name_mm}</DataText>
        </span>
      )}
    </>
  );
}

export function OptionsValues({ options }: Readonly<{ options: Pick<OptionsViewDto, 'groups'> }>) {
  const t = useTranslations('services.options');
  const locale = useLocale() as Locale;
  const groups = [...options.groups].sort((a, b) => a.sort_order - b.sort_order);
  if (groups.length === 0) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="service-values-options">
        {t('none')}
      </p>
    );
  }
  return (
    <ol className="grid gap-4" data-testid="service-values-options">
      {groups.map((group, gi) => (
        <li key={group.id} className="grid gap-1" data-testid={`options-text-group-${gi}`}>
          <h3 className="font-semibold">
            <Name row={group} locale={locale} />
          </h3>
          <ul className="grid gap-1 ps-4">
            {[...group.values]
              .sort((a, b) => a.sort_order - b.sort_order)
              .map((value) => (
                <li key={value.id}>
                  <Name row={value} locale={locale} />
                </li>
              ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}
