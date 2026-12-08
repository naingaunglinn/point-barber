import { Injectable } from '@nestjs/common';
import {
  APPROVAL_TYPE_GATES,
  APPROVAL_TYPE_KEYS,
  type ApprovalTypeKey,
  type BusinessDate,
  DASHBOARD_CARD_GATES,
  DASHBOARD_CARD_KEYS,
  DASHBOARD_TILE_GATES,
  DASHBOARD_TILE_KEYS,
  type DashboardCardKey,
  type DashboardGate,
  type DashboardTileKey,
  type MyDashboard,
  orderIndex,
  sameGate,
} from '@point/shared';

import type { GrantSet } from '../../../common/access/grant-set.js';
import type { Tx } from '../../../common/database/transaction-runner.js';

// DashboardRegistry (add-dashboards task 1.3 · design D1 · D2 · D3 · reading 1): the tiles, cards, approval types and
// *My day* sections, filled at module start by the supplier modules (`providers/<change>.ts`). An entry not
// registered is absent for everyone — no figure is made up (reading 1). Each entry names its gate, and the gate must
// be the locked one of `DASHBOARD_*_GATES` (risk R2: registering another code or level is a programming error that
// stops the start). The four lists come out in the fixed orders of `packages/shared/src/dashboard/keys.ts`, whatever
// the registration order.

/** What a supplier's function is given: the read-only snapshot and the caller (own employee only — API-PERM-04). */
export interface DashboardContext {
  readonly tx: Tx;
  readonly grants: GrantSet;
  readonly userId: string;
  readonly employeeId: string | undefined;
  /** Every active branch, in branch-code order — what a company-scope gate reaches. */
  readonly allBranchIds: readonly string[];
  /** Today in MMT. */
  readonly today: BusinessDate;
  /** The requested date (default today). */
  readonly date: BusinessDate;
}

/** A closed range of business dates a tile reads. */
export interface DashboardRange {
  readonly from: BusinessDate;
  readonly to: BusinessDate;
}

/** `today` = `date`; `month` = the 1st … `date`; `now` = a snapshot (no period, no comparison). */
export type TilePeriod = 'today' | 'month' | 'now';

export type TileValue = number | null | Record<string, unknown> | Record<string, unknown>[];

export interface DashboardTileEntry {
  readonly key: DashboardTileKey;
  readonly report_key: string;
  readonly unit: 'money' | 'count' | 'percent';
  readonly gate: DashboardGate;
  readonly period: TilePeriod;
  /** True for a scalar tile compared with the previous period (`comparison` is null otherwise). */
  readonly compare: boolean;
  /** The tile needs at least this many branches in reach (`branch_comparison_month` = 2). */
  readonly minBranches?: number;
  /** The report function behind the tile's code (reading 2); never its own SQL. */
  compute(
    ctx: DashboardContext,
    branchIds: readonly string[],
    range: DashboardRange,
  ): Promise<TileValue>;
}

export interface DashboardCardLink {
  readonly path: string;
  readonly query: Record<string, unknown>;
}

export interface DashboardCardEntry {
  readonly key: DashboardCardKey;
  readonly gate: DashboardGate;
  /** Every pending or open item of the kind in the branches, the caller's own included (reading 11). */
  count(ctx: DashboardContext, branchIds: readonly string[]): Promise<number>;
  /** Only the must-return card has an amount (reading 10). */
  amount?(ctx: DashboardContext, branchIds: readonly string[]): Promise<number | null>;
  link(branchId: string | undefined): DashboardCardLink;
}

export interface DashboardApprovalEntry {
  readonly type: ApprovalTypeKey;
  readonly gate: DashboardGate;
  /** The PENDING items the caller may decide by the supplier's own rule, never the caller's own. */
  countDecidable(ctx: DashboardContext): Promise<number>;
  readonly link: DashboardCardLink;
}

/** The members of `MyDashboard` one section fills; the others keep their empty value. */
export type MyDaySection = Partial<
  Pick<
    MyDashboard,
    | 'branch_id'
    | 'clock'
    | 'shifts_today'
    | 'current_visit'
    | 'next_booking'
    | 'upcoming_bookings'
    | 'completed_today_count'
    | 'unread_notifications'
    | 'earnings_visible'
    | 'earnings'
  >
> & { readonly pending?: Partial<MyDashboard['pending']> };

export interface DashboardSectionEntry {
  /** The supplier change this section belongs to, for the registration error and the module map. */
  readonly name: string;
  compute(ctx: DashboardContext, date: BusinessDate): Promise<MyDaySection>;
}

function lockedGate(kind: string, key: string, given: DashboardGate, locked: DashboardGate): void {
  if (!sameGate(given, locked)) {
    throw new Error(
      `DashboardRegistry: ${kind} ${key} is gated by ${JSON.stringify(given)}, the locked gate is ${JSON.stringify(locked)} (P8-RULE-16)`,
    );
  }
}

@Injectable()
export class DashboardRegistry {
  private readonly tileEntries = new Map<DashboardTileKey, DashboardTileEntry>();
  private readonly cardEntries = new Map<DashboardCardKey, DashboardCardEntry>();
  private readonly approvalEntries = new Map<ApprovalTypeKey, DashboardApprovalEntry>();
  private readonly sectionEntries = new Map<string, DashboardSectionEntry>();

  registerTile(entry: DashboardTileEntry): void {
    if (this.tileEntries.has(entry.key)) {
      throw new Error(`DashboardRegistry: tile ${entry.key} is already registered`);
    }
    lockedGate('tile', entry.key, entry.gate, DASHBOARD_TILE_GATES[entry.key]);
    this.tileEntries.set(entry.key, entry);
  }

  registerCard(entry: DashboardCardEntry): void {
    if (this.cardEntries.has(entry.key)) {
      throw new Error(`DashboardRegistry: card ${entry.key} is already registered`);
    }
    lockedGate('card', entry.key, entry.gate, DASHBOARD_CARD_GATES[entry.key]);
    this.cardEntries.set(entry.key, entry);
  }

  registerApproval(entry: DashboardApprovalEntry): void {
    if (this.approvalEntries.has(entry.type)) {
      throw new Error(`DashboardRegistry: approval type ${entry.type} is already registered`);
    }
    lockedGate('approval type', entry.type, entry.gate, APPROVAL_TYPE_GATES[entry.type]);
    this.approvalEntries.set(entry.type, entry);
  }

  registerSection(entry: DashboardSectionEntry): void {
    if (this.sectionEntries.has(entry.name)) {
      throw new Error(`DashboardRegistry: My day section ${entry.name} is already registered`);
    }
    this.sectionEntries.set(entry.name, entry);
  }

  /** The registered tiles in the P8-RULE-16 table order. */
  tiles(): DashboardTileEntry[] {
    return [...this.tileEntries.values()].sort(
      (a, b) => orderIndex(DASHBOARD_TILE_KEYS, a.key) - orderIndex(DASHBOARD_TILE_KEYS, b.key),
    );
  }

  /** The registered cards in the AD-DSH-04 order. */
  cards(): DashboardCardEntry[] {
    return [...this.cardEntries.values()].sort(
      (a, b) => orderIndex(DASHBOARD_CARD_KEYS, a.key) - orderIndex(DASHBOARD_CARD_KEYS, b.key),
    );
  }

  /** The registered approval types in the P8.DSH.04 order. */
  approvals(): DashboardApprovalEntry[] {
    return [...this.approvalEntries.values()].sort(
      (a, b) => orderIndex(APPROVAL_TYPE_KEYS, a.type) - orderIndex(APPROVAL_TYPE_KEYS, b.type),
    );
  }

  /** The registered *My day* sections in registration order. */
  sections(): DashboardSectionEntry[] {
    return [...this.sectionEntries.values()];
  }
}
