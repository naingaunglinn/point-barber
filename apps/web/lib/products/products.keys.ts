// The query keys of the catalogue screens (CG-UI-07 · add-product-catalogue design D11): every query and
// invalidation of lib/products and lib/suppliers takes its key from here. A write invalidates a ROOT, which
// reloads every list and page under it: `['product-categories']` is also the root of the ACTIVE list that
// Stock levels and the pickers read (`stockKeys.categories`).

export interface ProductFilters {
  readonly q: string;
  readonly statuses: readonly number[];
  readonly categoryId: string | undefined;
  readonly sellable: boolean | undefined;
  readonly includeArchived: boolean;
  /** The branch of the branch switcher: adds the quantity column; undefined = All branches. */
  readonly branchId: string | undefined;
}

export interface SupplierFilters {
  readonly q: string;
  readonly statuses: readonly number[];
  readonly includeArchived: boolean;
}

export const catalogueKeys = {
  categoriesRoot: ['product-categories'] as const,
  categories: (includeArchived: boolean) =>
    ['product-categories', { management: true, includeArchived }] as const,
  productsRoot: ['products'] as const,
  products: (filters: ProductFilters) => ['products', filters] as const,
  product: (id: string) => ['product', id] as const,
  productRoot: ['product'] as const,
  suppliersRoot: ['suppliers'] as const,
  suppliers: (filters: SupplierFilters) => ['suppliers', filters] as const,
  supplier: (id: string) => ['suppliers', 'one', id] as const,
};
