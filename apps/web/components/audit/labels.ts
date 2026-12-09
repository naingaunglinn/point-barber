import { useTranslations } from 'next-intl';

// The labels of the audit screens that may be missing from the language files: a table or a column the
// project has not labelled yet shows its name (add-audit-log-screen AL4 ★ — the field-name fallback).

interface Has {
  readonly has: (key: string) => boolean;
}

/** The entity filter's and the rows' name of a table: `audit.entity.<table>` or the table name. */
export function useEntityLabel(): (entityType: string) => string {
  const t = useTranslations('audit.entity');
  return (entityType) =>
    (t as unknown as Has).has(entityType) ? t(entityType as never) : entityType;
}

/** The label of a changed field: its `label_key` (`field.<table>.<column>`) when the files have it, else the column. */
export function useFieldLabel(): (labelKey: string, field: string) => string {
  const t = useTranslations();
  return (labelKey, field) => ((t as unknown as Has).has(labelKey) ? t(labelKey as never) : field);
}
