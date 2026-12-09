'use client';

import {
  type DashboardGate,
  DASHBOARD_CARD_GATES,
  DASHBOARD_TILE_GATES,
  type MeGrants,
  ScopeType,
} from '@point/shared';

import { useGrantsMe } from '../session/grants';

// Who has what on Home (add-dashboards design D6 · owner DS1 / DS2 ★, the ★ default of 09/Dec/2026 for a barber who holds
// a card code): the web mirror of the locked gate table `packages/shared/src/dashboard/gates.ts`. The API gates every tile
// and card by itself; this only decides which Home to open.

/** One locked code, or any code of a module (`view⁺`), at any scope — or at company scope when the gate says so. */
export function holdsGate(grants: MeGrants['grants'], gate: DashboardGate): boolean {
  const mine = grants.filter((grant) =>
    'code' in gate ? grant.code === gate.code : grant.code.startsWith(`${gate.module}.`),
  );
  return gate.company
    ? mine.some((grant) => grant.scope_type === ScopeType.COMPANY)
    : mine.length > 0;
}

export type HomeVariant = 'overview' | 'my-day';

/**
 * `'overview'` for a user who holds at least one tile code; everyone else gets *My day*. A user who holds only card codes
 * (a Barber with `stock.usage`, a leave approver without a report code) has *My day*, with the Needs-attention panel under
 * it (★ lead 09/Dec/2026 — spec text follows in point-sdd).
 */
export function useHomeVariant(): HomeVariant {
  const { grants } = useGrantsMe();
  return Object.values(DASHBOARD_TILE_GATES).some((gate) => holdsGate(grants, gate))
    ? 'overview'
    : 'my-day';
}

/** `true` when the user holds the code of at least one card: the Needs-attention panel is shown. */
export function useHasAttention(): boolean {
  const { grants } = useGrantsMe();
  return Object.values(DASHBOARD_CARD_GATES).some((gate) => holdsGate(grants, gate));
}
