'use client';

import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import { type WebsiteOverview, formatDate, localized } from '@point/shared';
import { DataText } from '@point/ui';

import { WebsiteBranchStatus } from './WebsiteBranchStatus';

// One branch of the overview and of Website › Branches (spec "The overview screen shows the site status…"):
// name, code, Public / Hidden, "Hours set" / "Hours not set" and the next closure; the row opens the
// branch's screen.
export function WebsiteBranchRow({
  branch,
}: Readonly<{ branch: WebsiteOverview['branches'][number] }>) {
  const t = useTranslations('website.overview');
  const locale = useLocale() as Locale;
  const closure = branch.next_closure;
  return (
    <li>
      <Link
        href={`/website/branches/${branch.id}`}
        data-testid={`website-branch-${branch.code}`}
        className="grid min-h-12 gap-1 px-3 py-2 hover:bg-muted"
      >
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-semibold">
            <DataText>{localized(branch, 'name', locale)}</DataText>
          </span>
          <DataText>{branch.code}</DataText>
          <WebsiteBranchStatus isPublic={branch.is_public} />
        </span>
        <span className="flex flex-wrap gap-x-3 text-sm text-muted-foreground">
          <span data-testid={`website-hours-${branch.code}`}>
            {branch.hours_configured ? t('hours_set') : t('hours_not_set')}
          </span>
          {closure === null ? null : (
            <span data-testid={`website-closure-${branch.code}`}>
              {t('next_closure', {
                from: formatDate(closure.start_date, { locale }),
                to: formatDate(closure.end_date, { locale }),
              })}
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}
