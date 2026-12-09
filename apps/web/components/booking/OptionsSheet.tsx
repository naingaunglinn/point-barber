'use client';

import {
  type OptionGroupDto,
  type ServiceListItemDto,
  localized,
  moneyFromWire,
} from '@point/shared';
import {
  OptionPicker,
  type OptionGroup,
  type OptionGroups,
  type SoldCell,
  Skeleton,
  Sheet,
} from '@point/ui';
import { useLocale, useTranslations } from 'next-intl';

import { useServiceOptions, useVariantCells } from '../../lib/booking/queries';

// The option picker of an OPTIONS service (AD-BKG-01 5 · P2.OPT.01 / 03 · D-SVC-05 · FE-BK-06 · add-staff-booking
// task 7.4): the groups and values of the service, limited to the combinations sold at the branch with their
// price and duration for the date and the place; "Add" hands back the variant and its label.

export interface ChosenVariant {
  readonly variantId: string;
  /** The combination in the UI language (`Black · Short`). */
  readonly label: string;
}

/** What the sheet needs of a service: its id and its names. */
export type SheetService = Pick<ServiceListItemDto, 'id' | 'name_mm' | 'name_en'>;

export interface OptionsSheetProps<S extends SheetService = ServiceListItemDto> {
  readonly service: S | null;
  readonly branchId: string | undefined;
  readonly home: boolean;
  readonly date: string;
  readonly onClose: () => void;
  readonly onAdd: (service: S, variant: ChosenVariant) => void;
  /** A line under the title (the POS says which line is being changed). */
  readonly hint?: string;
  /** The button's text when it is not "Add" (the POS: "Change"). */
  readonly actionLabel?: string;
}

const bilingual = (named: { name_mm: string; name_en: string | null }) => ({
  mm: named.name_mm,
  en: named.name_en,
});

const toGroup = (group: OptionGroupDto): OptionGroup => ({
  id: group.id,
  name: bilingual(group),
  values: group.values.map((value) => ({ id: value.id, name: bilingual(value) })),
});

export function OptionsSheet<S extends SheetService = ServiceListItemDto>({
  service,
  branchId,
  home,
  date,
  onClose,
  onAdd,
  hint,
  actionLabel,
}: OptionsSheetProps<S>) {
  const t = useTranslations('booking.drawer.services');
  const locale = useLocale() as 'my' | 'en';
  const options = useServiceOptions(service?.id ?? null);
  const cells = useVariantCells({ serviceId: service?.id ?? null, branchId, home, date });
  if (service === null) return null;
  const groups = options.data?.groups ?? [];
  const sold = (cells.data ?? []).filter((cell) => cell.sold && cell.price_amount !== null);
  const ready = options.data !== undefined && cells.data !== undefined;
  const [first, second] = groups;
  if (!ready || first === undefined) {
    return (
      <Sheet
        open
        onOpenChange={(open) => (open ? undefined : onClose())}
        side="bottom"
        title={t('pickerTitle')}
      >
        {options.isError || cells.isError ? (
          <p role="alert">{t('optionsFailed')}</p>
        ) : (
          <Skeleton shape="text" count={3} />
        )}
      </Sheet>
    );
  }
  const pickerGroups: OptionGroups =
    second === undefined ? [toGroup(first)] : [toGroup(first), toGroup(second)];
  const soldCells: SoldCell[] = sold.map((cell) => ({
    valueIds: cell.value_ids,
    price_amount: moneyFromWire(cell.price_amount ?? 0),
    duration_minutes: cell.duration_minutes ?? 0,
  }));
  return (
    <OptionPicker
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      serviceName={{ mm: service.name_mm, en: service.name_en }}
      groups={pickerGroups}
      cells={soldCells}
      {...(hint === undefined ? {} : { hint })}
      {...(actionLabel === undefined ? {} : { actionLabel })}
      onAdd={(chosen) => {
        const cell = sold.find(
          (item) =>
            item.value_ids.length === chosen.valueIds.length &&
            item.value_ids.every((id, index) => id === chosen.valueIds[index]),
        );
        if (cell === undefined) return;
        onAdd(service, {
          variantId: cell.id,
          label: localized({ label_mm: cell.label_mm, label_en: cell.label_en }, 'label', locale),
        });
      }}
    />
  );
}
