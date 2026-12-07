// The query keys of the Website screens (CG-UI-07 · add-website-management design D15): every query and
// invalidation of lib/website takes its key from here. Invalidating `all` reloads the overview, every
// branch's hours and every closure list.

export const websiteKeys = {
  all: ['website'] as const,
  overview: ['website', 'overview'] as const,
  hours: (branchId: string) => ['website', 'hours', branchId] as const,
  closures: (branchId: string, all: boolean) => ['website', 'closures', branchId, all] as const,
  team: ['website', 'team'] as const,
  qr: (branchId: string) => ['website', 'qr', branchId] as const,
};
