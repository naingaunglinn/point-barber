import { useTranslations } from 'next-intl';

// The labels of the audit screens that may be missing from the language files: a table the project has not
// labelled yet shows its name (add-audit-log-screen AL1 ★).

interface Has {
  readonly has: (key: string) => boolean;
}

/** The entity filter's and the rows' name of a table: `audit.entity.<table>` or the table name. */
export function useEntityLabel(): (entityType: string) => string {
  const t = useTranslations('audit.entity');
  return (entityType) =>
    (t as unknown as Has).has(entityType) ? t(entityType as never) : entityType;
}
