// The key of one page of a cursor-paged list (CG-UI-07 · add-product-catalogue design D11): the list's own key
// root (`['products', filters]`) plus the page size and the cursor, so a write that invalidates the root
// reloads every page under it.
export const listKeys = {
  page: (root: readonly unknown[], limit: number, cursor: string | null) =>
    [...root, { limit, cursor }] as const,
};
