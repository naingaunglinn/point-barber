'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

import { useCan } from '../session/grants';
import { type InboxTab, useInboxTabs, visibleInboxTabs } from './registry';
import './tabs';

// The counts of the approvals inbox (add-notifications-inbox design D12 · AD-NTF-05 · AD-PERF-03): each
// visible tab's `useCount()` runs in its own small component, so the number of hooks never changes with the
// user's grants, and reports into one map that the rail, the bottom navigation and the tab strip read. A
// count that is still loading (`undefined`) is 0 in the total; the badge shows `99+` above 99 (CountBadge).

type Counts = ReadonlyMap<string, number | undefined>;

const EMPTY: Counts = new Map();
const CountsContext = createContext<Counts>(EMPTY);

function CountReporter({
  tab,
  report,
}: Readonly<{ tab: InboxTab; report: (key: string, count: number | undefined) => void }>) {
  const count = tab.useCount();
  const { key } = tab;
  useEffect(() => {
    report(key, count);
  }, [report, key, count]);
  return null;
}

/** Above the staff shell: mounts one reporter per visible tab. */
export function InboxCountsProvider({ children }: Readonly<{ children: ReactNode }>) {
  const tabs = useInboxTabs();
  const [counts, setCounts] = useState<Counts>(EMPTY);
  const report = useCallback((key: string, count: number | undefined) => {
    setCounts((previous) =>
      previous.has(key) && previous.get(key) === count
        ? previous
        : new Map(previous).set(key, count),
    );
  }, []);
  return (
    <CountsContext.Provider value={counts}>
      {tabs.map((tab) => (
        <CountReporter key={tab.key} tab={tab} report={report} />
      ))}
      {children}
    </CountsContext.Provider>
  );
}

/** The count of one tab: `undefined` while it loads (or before its first report). */
export function useInboxTabCount(key: string): number | undefined {
  return useContext(CountsContext).get(key);
}

/** The sum of the visible tabs' counts; a loading count is 0 (NT-2). */
export function useInboxTotal(): number {
  const counts = useContext(CountsContext);
  const can = useCan();
  return visibleInboxTabs(can).reduce((sum, tab) => sum + (counts.get(tab.key) ?? 0), 0);
}
