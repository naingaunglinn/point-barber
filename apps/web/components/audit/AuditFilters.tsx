'use client';

import { useLocale, useMessages, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import { isLocale } from '@point/i18n';
import { localized } from '@point/shared';
import { ChoiceGroup, DataText, FilterBar, type FilterValue } from '@point/ui';

import type { AuditAccess } from '../../lib/audit/access';
import { ChipToggle } from '../stock/ChipToggle';
import { useEntityLabel } from './labels';

// The filters of Settings › Audit log (add-audit-log-screen design D8 · AD-AUD-01 · AD-LIST-01 · AD-LIST-05): the
// record type (a picker of the tables the files name), the person (chips of the people on the rows read so
// far — no list of users with an audit id exists), the branch (chips of the branches `audit.view` reaches; *All
// branches* only with company scope — AD-NAV-04), the dates (presets, opening on the last 7 days) and the
// source. One component, shown beside the list from 768 px and in a sheet below it.

export interface AuditFilterState {
  readonly entity: string;
  readonly actor: string;
  readonly branches: readonly string[];
  readonly sources: readonly number[];
  readonly range: FilterValue;
}

// The picker's own value for "every type" (a choice needs a value; the filter itself uses '').
const ANY = '*';
export const AUDIT_SOURCES = [1, 2, 3] as const;
const DATE_PRESETS = [
  'today',
  'yesterday',
  'last7Days',
  'thisMonth',
  'lastMonth',
  'custom',
] as const;

export interface AuditFiltersProps {
  readonly value: AuditFilterState;
  readonly onChange: (value: AuditFilterState) => void;
  readonly access: AuditAccess;
  /** The people seen on the rows read so far: user id → name. */
  readonly actors: ReadonlyMap<string, string>;
}

const toggled = <T,>(list: readonly T[], item: T): readonly T[] =>
  list.includes(item) ? list.filter((value) => value !== item) : [...list, item];

export function AuditFilters({ value, onChange, access, actors }: AuditFiltersProps) {
  const t = useTranslations('audit');
  const tCommon = useTranslations('common');
  const entityLabel = useEntityLabel();
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const tables = Object.keys((useMessages() as { audit: { entity: object } }).audit.entity);
  const options = [...new Set([...tables, ...(value.entity === '' ? [] : [value.entity])])]
    .map((table) => ({ value: table, label: entityLabel(table) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const set = (patch: Partial<AuditFilterState>) => onChange({ ...value, ...patch });

  return (
    <div className="flex flex-col gap-4" data-testid="audit-filters">
      <div role="group" aria-label={t('filter.dates')}>
        <FilterBar
          value={value.range}
          onChange={(range) => set({ range })}
          presets={DATE_PRESETS}
          syncToUrl={false}
        />
      </div>
      <ChoiceGroup
        label={t('filter.entity')}
        options={[{ value: ANY, label: t('filter.entityAll') }, ...options]}
        value={value.entity === '' ? ANY : value.entity}
        onChange={(entity) => set({ entity: entity === ANY ? '' : entity })}
        data-testid="audit-filter-entity"
      />
      {actors.size > 0 || value.actor !== '' ? (
        <Chips label={t('filter.actor')}>
          <ChipToggle
            pressed={value.actor === ''}
            onPress={() => set({ actor: '' })}
            testId="audit-filter-actor-all"
          >
            {t('filter.actorAll')}
          </ChipToggle>
          {[...actors].map(([userId, name]) => (
            <ChipToggle
              key={userId}
              pressed={value.actor === userId}
              onPress={() => set({ actor: userId })}
              testId={`audit-filter-actor-${userId}`}
            >
              <DataText>{name}</DataText>
            </ChipToggle>
          ))}
        </Chips>
      ) : null}
      <Chips label={t('filter.branch')}>
        {access.company ? (
          <ChipToggle
            pressed={value.branches.length === 0}
            onPress={() => set({ branches: [] })}
            testId="audit-filter-branch-all"
          >
            {tCommon('branch.all')}
          </ChipToggle>
        ) : null}
        {access.branches.map((branch) => (
          <ChipToggle
            key={branch.id}
            pressed={value.branches.includes(branch.id)}
            onPress={() => set({ branches: toggled(value.branches, branch.id) })}
            testId={`audit-filter-branch-${branch.id}`}
          >
            <DataText>{localized(branch, 'name', locale)}</DataText>
          </ChipToggle>
        ))}
      </Chips>
      <Chips label={t('filter.source')}>
        {AUDIT_SOURCES.map((source) => (
          <ChipToggle
            key={source}
            pressed={value.sources.includes(source)}
            onPress={() => set({ sources: toggled(value.sources, source) })}
            testId={`audit-filter-source-${source}`}
          >
            {t(`source.${source}`)}
          </ChipToggle>
        ))}
      </Chips>
    </div>
  );
}

function Chips({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-semibold" aria-hidden>
        {label}
      </span>
      <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
        {children}
      </div>
    </div>
  );
}
