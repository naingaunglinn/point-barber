// The query keys of My earnings (CG-UI-07 · add-commission-estimate design D8): under `['me']`, so the session layer's
// invalidation of the signed-in user (a `session.updated`, a changed flag) reloads them too; `all` is what a finished
// sale invalidates. Nothing under it is persisted (AD-PERM-05 · recorded reading 16).
export const earningsKeys = {
  all: ['me', 'earnings'] as const,
  month: (month: string | undefined) => ['me', 'earnings', month ?? 'current'] as const,
};
