import { REPORT_KEYS, REPORT_SLUG, type DashboardTile } from '@point/shared';

// Where a tile or a card leads (add-dashboards spec "The tile opens its report" · AD-DSH-02 · AD-DSH-04): the report's
// screen with the tile's branch and dates, or the `path` and `query` the API gave for a card. A report with no screen of
// its own (a key outside the catalogue) gives no link.

const queryOf = (query: Readonly<Record<string, unknown>>): string => {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      params.set(name, String(value));
    }
  }
  const text = params.toString();
  return text === '' ? '' : `?${text}`;
};

export function tileHref(link: DashboardTile['link']): string | undefined {
  const key = REPORT_KEYS.find((candidate) => candidate === link.report_key);
  return key === undefined ? undefined : `/reports/${REPORT_SLUG[key]}${queryOf(link.query)}`;
}

export function cardHref(link: {
  readonly path: string;
  readonly query: Readonly<Record<string, unknown>>;
}): string {
  return `${link.path}${queryOf(link.query)}`;
}
