import type { ComponentType } from 'react';

import { useCan } from '../session/grants';

// The approvals inbox registry (add-notifications-inbox design D12 · AD-NTF-04 · AD-NTF-05 · owner
// questions NT-1, NT-2, NT-7): the screen `/approvals` is a shell and each change registers its own tab —
// `registerInboxTab({ key, labelKey, order, visible, useCount, List })` from its own client code (one line
// of `tabs.ts`). The shell holds no business rule of a tab: `visible(can)` decides from the user's grants,
// `useCount()` returns the number waiting (`undefined` while loading) and `List` is the tab's list.
//
// `useCount` must be a query that refetches on window focus (AD-PERF-03): the shell mounts it for every
// visible tab and refetches nothing itself. Orders: discount 10 · leave 20 · expense 30 · income 40 ·
// attendance 50 · purchase 60.

/** The grants test of the signed-in user, as `useCan()` gives it. */
export type InboxCan = ReturnType<typeof useCan>;

export interface InboxTab {
  /** Unique; the test id is `inbox-tab-<key>`. */
  readonly key: string;
  /** A full language key, e.g. `leave.inbox.tab` (translated from the root namespace). */
  readonly labelKey: string;
  readonly order: number;
  /** Whether this user sees the tab — from the grants only. */
  readonly visible: (can: InboxCan) => boolean;
  /** The number of items waiting for this user; `undefined` while loading. A hook. */
  readonly useCount: () => number | undefined;
  /** The tab's list; it brings its own loading, empty and error states. */
  readonly List: ComponentType;
}

let registered: readonly InboxTab[] = [];

/** A duplicate `key` throws (two changes must not share a tab). */
export function registerInboxTab(tab: InboxTab): void {
  if (registered.some((other) => other.key === tab.key)) {
    throw new Error(`inbox tab "${tab.key}" is already registered`);
  }
  registered = [...registered, tab].sort((a, b) => a.order - b.order);
}

/** Every registered tab, by `order`. */
export function allInboxTabs(): readonly InboxTab[] {
  return registered;
}

/** For tests only: forget every registered tab. */
export function resetInboxTabs(): void {
  registered = [];
}

/** The visible tabs of this user, by `order`. */
export function visibleInboxTabs(can: InboxCan): readonly InboxTab[] {
  return registered.filter((tab) => tab.visible(can));
}

export function useInboxTabs(): readonly InboxTab[] {
  return visibleInboxTabs(useCan());
}
