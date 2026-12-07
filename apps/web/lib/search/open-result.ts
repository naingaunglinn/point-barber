// Where a chosen result goes (add-global-search design D4 · AD-NAV-06 · task 3.2 / 5.2): a customer, a sale and an
// employee have their own page; a booking opens its drawer over the page the person is on, through
// `?drawer=booking:<id>` (AD-LIST-03), the other parameters kept.

export type SearchResultKind = 'customer' | 'booking' | 'sale' | 'employee';

/** The address of a result, from the page `pathname` with its `search` parameters. */
export function resultAddress(
  kind: SearchResultKind,
  id: string,
  page: { readonly pathname: string; readonly search: string },
): string {
  switch (kind) {
    case 'customer':
      return `/customers/${id}`;
    case 'sale':
      return `/sales/${id}`;
    case 'employee':
      return `/employees/${id}`;
    case 'booking': {
      const params = new URLSearchParams(page.search);
      params.delete('drawer');
      const rest = params.toString();
      const drawer = `drawer=booking:${id}`;
      return `${page.pathname}?${rest === '' ? drawer : `${rest}&${drawer}`}`;
    }
  }
}
