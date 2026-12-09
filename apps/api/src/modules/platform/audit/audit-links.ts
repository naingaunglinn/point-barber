// `link_path` of a row (add-audit-log-screen design D7 · owner AL7 ★ · AD-NAV-06): the screen of the record, only for
// entity types that have a page on `main`. The link is a convenience; the target page applies its own access rule.
// Types without a page answer null. The later mounts add their own types in part B2.

/** The values the links read from the row's own image (`{image.sale_id}`). */
export interface LinkImage {
  readonly sale_id?: string | null;
}

type LinkOf = (entityId: string | null, image: LinkImage) => string | null;

const LINKS: ReadonlyMap<string, LinkOf> = new Map<string, LinkOf>(
  Object.entries({
    branches: (id) => (id === null ? null : `/settings/branches/${id}`),
    companies: () => '/settings/company',
    sales: (id) => (id === null ? null : `/sales/${id}`),
    sale_items: (_id, image) => saleLink(image),
    payments: (_id, image) => saleLink(image),
  }),
);

function saleLink(image: LinkImage): string | null {
  return typeof image.sale_id === 'string' && image.sale_id !== ''
    ? `/sales/${image.sale_id}`
    : null;
}

export function linkPath(
  entityType: string,
  entityId: string | null,
  image: LinkImage,
): string | null {
  const link = LINKS.get(entityType);
  return link === undefined ? null : link(entityId, image);
}
