'use client';

import { Check, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState, type ReactNode } from 'react';

import {
  formatDuration,
  formatMoney,
  localized,
  moneyFromWire,
  type PublicBookingOptionsDto,
} from '@point/shared';
import {
  Button,
  ChoiceGroup,
  OptionPicker,
  Skeleton,
  useFormat,
  type OptionGroups,
  type SoldCell,
} from '@point/ui';

import {
  figuresOf,
  visibleServices,
  withService,
  withoutService,
  type OptionsService,
} from '../../../lib/site/booking/catalogue';
import { usePublicOptions } from '../../../lib/site/booking/options';
import { textIn } from '../../../lib/site/text-in';
import { useBookingFlow } from './flow-context';

// The services step (FE-BK-04 · FE-BK-05 · FE-BK-06 · D-BKG-03 · D-SVC-05 · owner #8 · tasks 9.2 – 9.3): *At the shop* /
// *At my home* where the branch has a home service, category chips, the services of the branch with their duration
// and price (always shown inside the modal — OPEN-35), "+" / "✓ Added", *Choose options* for an option service, and the
// cap of `rules.max_services` with its sentence. At home only the services a home barber does are listed.
const SEARCH_FROM = 15;

function ServiceRow({
  service,
  chosen,
  atCap,
  options,
  onAdd,
  onRemove,
}: Readonly<{
  service: OptionsService;
  chosen: boolean;
  atCap: boolean;
  options: PublicBookingOptionsDto;
  onAdd: (cellId: string | null) => void;
  onRemove: () => void;
}>) {
  const t = useTranslations('book.services');
  const common = useTranslations('common.action');
  const { locale } = useFormat('ServiceRow');
  const format = useFormat('ServiceRow');
  const [picking, setPicking] = useState(false);
  const [more, setMore] = useState(false);
  const name = localized(service, 'name', locale);
  const description = textIn(locale, service.public_description_mm, service.public_description_en);
  const simple = service.pricing_mode === 1;
  const figures = simple ? figuresOf(service, null, locale) : null;
  const toggle = () => {
    if (chosen) onRemove();
    else if (simple) onAdd(null);
    else setPicking(true);
  };
  const cells: SoldCell[] = service.variants.map((cell) => ({
    valueIds: cell.value_ids,
    price_amount: moneyFromWire(cell.price_amount),
    duration_minutes: cell.duration_minutes,
  }));
  const groups = service.option_groups.map((group) => ({
    id: group.id,
    name: { mm: group.name_mm, en: group.name_en },
    values: group.values.map((value) => ({
      id: value.id,
      name: { mm: value.name_mm, en: value.name_en },
    })),
  }));
  const [first, second] = groups;
  const optionGroups: OptionGroups | null =
    first === undefined ? null : second === undefined ? [first] : [first, second];
  const blocked = atCap && !chosen;
  return (
    <li
      data-slot="service-row"
      data-service={service.id}
      className="flex items-start justify-between gap-3 rounded-lg border border-border p-4"
    >
      <div className="flex min-w-0 flex-col gap-1">
        <h3 className="text-lg font-bold">{name}</h3>
        <p className="font-numeric text-base">
          {figures === null
            ? t('chooseOptions')
            : `${formatDuration(figures.durationMinutes, { locale })} · ${formatMoney(moneyFromWire(figures.priceAmount), format)}`}
        </p>
        {description === null ? null : (
          <>
            <p className={more ? 'text-base' : 'line-clamp-2 text-base'}>{description}</p>
            {more || description.length <= 80 ? null : (
              <Button
                variant="ghost"
                className="min-h-11 self-start px-0"
                onClick={() => setMore(true)}
              >
                {common('more')}
              </Button>
            )}
          </>
        )}
        {blocked ? (
          <p className="text-sm text-muted-foreground">
            {t('limit', { max: options.rules.max_services })}
          </p>
        ) : null}
      </div>
      <OptionPickerHost
        open={picking}
        onOpenChange={setPicking}
        service={service}
        groups={optionGroups}
        cells={cells}
        hint={t('optionsHint')}
        onAdd={(cell) => {
          const found = service.variants.find((variant) =>
            variant.value_ids.every((id, index) => id === cell.valueIds[index]),
          );
          setPicking(false);
          if (found !== undefined) onAdd(found.id);
        }}
      >
        <Button
          variant={chosen ? 'primary' : 'secondary'}
          iconOnly
          icon={chosen ? <Check /> : <Plus />}
          aria-label={chosen ? t('added', { name }) : t('add', { name })}
          aria-pressed={chosen}
          disabled={blocked}
          onClick={toggle}
        />
      </OptionPickerHost>
    </li>
  );
}

function OptionPickerHost({
  groups,
  service,
  cells,
  children,
  ...rest
}: Readonly<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  service: OptionsService;
  groups: OptionGroups | null;
  cells: SoldCell[];
  hint: string;
  onAdd: (cell: SoldCell) => void;
  children: ReactNode;
}>) {
  if (groups === null) return <>{children}</>;
  return (
    <OptionPicker
      {...rest}
      serviceName={{ mm: service.name_mm, en: service.name_en }}
      groups={groups}
      cells={cells}
    >
      {children}
    </OptionPicker>
  );
}

export function ServicesStep() {
  const t = useTranslations('book.services');
  const system = useTranslations('site.system');
  const common = useTranslations('common.action');
  const { locale, selection, choose, unavailable } = useBookingFlow();
  const query = usePublicOptions(selection.branch, selection.location);
  const [category, setCategory] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const failed = query.isError ? query.error : null;
  useEffect(() => {
    if (failed !== null) unavailable(failed);
  }, [failed, unavailable]);

  if (query.isPending) return <Skeleton shape="card" count={3} delayMs={150} />;
  if (query.isError) {
    return (
      <div role="alert" className="flex flex-col gap-3">
        <p className="text-base">{system('error_body')}</p>
        <Button onClick={() => void query.refetch()}>{common('retry')}</Button>
      </div>
    );
  }
  const options = query.data;
  const listed = visibleServices(options, selection.location);
  const needle = search.trim().toLowerCase();
  const shown = listed.filter(
    (service) =>
      (category === null || service.category_id === category) &&
      (needle === '' ||
        `${service.name_mm} ${service.name_en ?? ''}`.toLowerCase().includes(needle)),
  );
  const atCap = selection.services.length >= options.rules.max_services;
  return (
    <div className="flex flex-col gap-4" data-slot="services-step">
      {options.home_available ? (
        <ChoiceGroup
          aria-label={t('where')}
          value={selection.location}
          options={[
            { value: 'shop', label: t('shop') },
            { value: 'home', label: t('home') },
          ]}
          onChange={(location) => choose({ ...selection, location })}
        />
      ) : null}
      {listed.length > SEARCH_FROM ? (
        <input
          type="search"
          className="min-h-12 rounded-md border border-border px-3 text-base"
          aria-label={t('search')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      ) : null}
      <div role="group" aria-label={t('categories')} className="flex gap-2 overflow-x-auto">
        {[
          { id: null, label: t('all') },
          ...options.categories.map((c) => ({ id: c.id, label: localized(c, 'name', locale) })),
        ].map((chip) => (
          <Button
            key={chip.id ?? 'all'}
            variant={category === chip.id ? 'primary' : 'secondary'}
            aria-pressed={category === chip.id}
            onClick={() => setCategory(chip.id)}
          >
            {chip.label}
          </Button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="text-base text-muted-foreground">{t('empty')}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {shown.map((service) => (
            <ServiceRow
              key={service.id}
              service={service}
              options={options}
              chosen={selection.services.includes(service.id)}
              atCap={atCap}
              onAdd={(cellId) => choose(withService(selection, service.id, cellId))}
              onRemove={() => choose(withoutService(selection, service.id))}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
