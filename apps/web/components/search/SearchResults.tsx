'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import { type GlobalSearchResult, moneyFromWire } from '@point/shared';
import { DateText, MoneyText, StatusBadge } from '@point/ui';

import type { SearchResultKind } from '../../lib/search/open-result';

// The results of the global search (add-global-search design D4 · AD-NAV-05 · AD-NAV-06 · AD-LIST-03 ·
// AD-CMP-05 · AD-FMT-01 … 04): the groups Customers, Bookings, Sales and Employees in that order, a group
// without results not shown. One flat list of options runs through the groups, so ArrowUp / ArrowDown move
// across them; the box owns the selection and the keys, this only draws. The customer's phone arrives in
// its written form (`09 7712 3456`), the employee's second line is the employee code.

export type SearchGroupName = 'customers' | 'bookings' | 'sales' | 'employees';

/** One chosen thing in the list, in the order the groups show them. */
export interface SearchOption {
  readonly kind: SearchResultKind;
  readonly id: string;
  readonly node: ReactNode;
}

export interface SearchGroup {
  readonly group: SearchGroupName;
  readonly options: readonly SearchOption[];
}

const Dot = () => (
  <span aria-hidden className="text-muted-foreground">
    ·
  </span>
);

/** The groups with their options, in the order of AD-NAV-05; empty groups are left out. */
export function searchGroups(result: GlobalSearchResult): readonly SearchGroup[] {
  const groups: readonly SearchGroup[] = [
    {
      group: 'customers',
      options: result.customers.map((hit): SearchOption => ({
        kind: 'customer',
        id: hit.id,
        node: (
          <>
            <span className="font-semibold">{hit.name}</span>
            <Dot />
            <span className="font-numeric">{hit.phone}</span>
          </>
        ),
      })),
    },
    {
      group: 'bookings',
      options: result.bookings.map((hit): SearchOption => ({
        kind: 'booking',
        id: hit.id,
        node: (
          <>
            <span className="font-semibold">{hit.customer_name}</span>
            <Dot />
            <DateText value={hit.starts_at} mode="datetime" />
            <Dot />
            <StatusBadge table="bookings" code={hit.status} />
          </>
        ),
      })),
    },
    {
      group: 'sales',
      options: result.sales.map((hit): SearchOption => ({
        kind: 'sale',
        id: hit.id,
        node: (
          <>
            <span className="font-numeric font-semibold">{hit.receipt_number}</span>
            <Dot />
            <DateText value={hit.finished_at} />
            <Dot />
            <MoneyText amount={moneyFromWire(hit.total_amount)} />
          </>
        ),
      })),
    },
    {
      group: 'employees',
      options: result.employees.map((hit): SearchOption => ({
        kind: 'employee',
        id: hit.id,
        node: (
          <>
            <span className="font-semibold">{hit.title}</span>
            {hit.subtitle === null || hit.subtitle === undefined ? null : (
              <>
                <Dot />
                <span className="font-numeric">{hit.subtitle}</span>
              </>
            )}
          </>
        ),
      })),
    },
  ];
  return groups.filter((entry) => entry.options.length > 0);
}

export interface SearchResultsProps {
  readonly groups: readonly SearchGroup[];
  /** The index (across the groups) of the highlighted option, or -1. */
  readonly activeIndex: number;
  readonly listboxId: string;
  /** The id of option `index` (for `aria-activedescendant`). */
  readonly optionId: (index: number) => string;
  readonly onChoose: (option: SearchOption) => void;
}

export function SearchResults({
  groups,
  activeIndex,
  listboxId,
  optionId,
  onChoose,
}: SearchResultsProps) {
  const t = useTranslations('search');
  let index = 0;
  return (
    <div role="listbox" id={listboxId} aria-label={t('open')} className="grid gap-3">
      {groups.map(({ group, options }) => {
        const headingId = `${listboxId}-${group}`;
        return (
          <div
            key={group}
            role="group"
            aria-labelledby={headingId}
            data-testid={`search-group-${group}`}
          >
            {/* Not a heading: a listbox group is named by its label, and only options may stand in it. */}
            <div id={headingId} className="px-3 pb-1 text-xs font-semibold text-muted-foreground">
              {t(`group.${group}`)}
            </div>
            {options.map((option) => {
              const at = index;
              index += 1;
              return (
                <div
                  key={`${option.kind}-${option.id}`}
                  role="option"
                  id={optionId(at)}
                  aria-selected={at === activeIndex}
                  tabIndex={-1}
                  data-testid={`search-option-${option.kind}-${option.id}`}
                  className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-2 gap-y-1 rounded-md px-3 py-2 text-sm aria-selected:bg-accent aria-selected:text-accent-foreground"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onChoose(option)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' && event.key !== ' ') return;
                    event.preventDefault();
                    onChoose(option);
                  }}
                >
                  {option.node}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
