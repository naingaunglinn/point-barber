'use client';

import { type SaleItemDto, type ServiceListItemDto, localized } from '@point/shared';
import { useLocale, useTranslations } from 'next-intl';

import { type SheetService, OptionsSheet } from '../booking/OptionsSheet';

// The option picker of a visit's sale (add-option-services task 7.2 / 7.3 · AD-POS-04 · AD-POS-05 · FE-BK-06 ·
// P2.OPT.01 / 03 · P4.SAL.04 / 05): the groups of the service and, as the combinations, only those sold at the
// sale's branch (location 1) on the visit's business date, each with its price and duration before the button.
// `add` puts a new line (the button says "Add"), `change` re-chooses the option of a line (the button says
// "Change"); either way the screen sends the request and the line shows the answer, never a guess.

export type OptionChoice =
  | {
      readonly kind: 'add';
      readonly service: ServiceListItemDto;
      /** The answer of "Why was this added?" on a COMPLETED visit. */
      readonly addedReason?: string;
    }
  | { readonly kind: 'change'; readonly service: SheetService; readonly item: SaleItemDto };

export interface OptionServiceSheetProps {
  readonly choice: OptionChoice | null;
  readonly branchId: string;
  /** The visit's business date (`YYYY-MM-DD`). */
  readonly date: string;
  readonly onClose: () => void;
  /** The chosen combination's variant id: the screen sends the request; resolves true after a 200. */
  readonly onChoose: (variantId: string) => Promise<boolean>;
}

export function OptionServiceSheet({
  choice,
  branchId,
  date,
  onClose,
  onChoose,
}: OptionServiceSheetProps) {
  const t = useTranslations('pos.option');
  const locale = useLocale() as 'my' | 'en';
  return (
    <OptionsSheet
      service={choice?.service ?? null}
      branchId={branchId}
      home={false}
      date={date}
      onClose={onClose}
      onAdd={(_service, variant) => void onChoose(variant.variantId)}
      {...(choice?.kind === 'change'
        ? {
            hint: t('changeHint', { line: localized(choice.item, 'description', locale) }),
            actionLabel: t('changeAction'),
          }
        : {})}
      key={`${choice?.kind ?? 'none'}-${choice?.service.id ?? ''}`}
    />
  );
}
