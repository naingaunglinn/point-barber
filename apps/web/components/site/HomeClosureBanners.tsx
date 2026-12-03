'use client';

import type { Locale } from '@point/i18n';
import { businessDateOf, localized, plusDays, type PublicBranchSummary } from '@point/shared';

import { useMmtNow } from '../../lib/site/use-mmt-now';
import { ClosureNotice } from './ClosureNotice';

/** A closure reaches the home page when it is current or starts within this many days (FE-GLB-03). */
export const HOME_CLOSURE_DAYS_AHEAD = 7;

// The closure banner of the home page (FE-GLB-03 · D-WEB-04): a closure that is current or starts within the next
// 7 days of Myanmar Time, by the clock of "open now" (PS6) — so it needs the browser's instant and the server
// HTML has none. Not dismissible. The closures of a branch stay on its card whatever the date.
export function HomeClosureBanners({
  locale,
  branches,
}: Readonly<{ locale: Locale; branches: readonly PublicBranchSummary[] }>) {
  const now = useMmtNow();
  if (now === null) return null;
  const today = businessDateOf(now);
  const until = plusDays(today, HOME_CLOSURE_DAYS_AHEAD);
  const shown = branches.flatMap((branch) =>
    branch.closures
      .filter((closure) => closure.end_date >= today && closure.start_date <= until)
      .map((closure) => ({ branch, closure })),
  );
  if (shown.length === 0) return null;
  return (
    <div
      data-slot="home-closures"
      className="mx-auto flex w-full max-w-[70rem] flex-col gap-2 px-4 pt-4"
    >
      {shown.map(({ branch, closure }) => (
        <ClosureNotice
          key={`${branch.code}:${closure.start_date}`}
          locale={locale}
          branchName={localized(branch, 'name', locale)}
          closure={closure}
        />
      ))}
    </div>
  );
}
