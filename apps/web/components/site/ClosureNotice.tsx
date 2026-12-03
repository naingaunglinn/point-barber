'use client';

import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import { formatDate, localized, type PublicClosure } from '@point/shared';

// A closure notice (FE-GLB-03 · FE-CMP-08 · D-WEB-04): "<branch> is closed <start> – <end> · <notice>" in the
// warning tone with an alert icon. Not dismissible and not styled like the announcement bar. The notice is the
// admin's text in the page language, the Myanmar one when the English is empty (FE-L10N-02).
export function ClosureNotice({
  locale,
  branchName,
  closure,
}: Readonly<{ locale: Locale; branchName: string; closure: PublicClosure }>) {
  const t = useTranslations('site.closure');
  return (
    <div
      role="note"
      data-slot="closure-notice"
      className="flex items-start gap-3 rounded-md bg-warning p-3 text-base text-warning-foreground"
    >
      <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
      <p>
        {t('notice', {
          branch: branchName,
          start: formatDate(closure.start_date, { locale }),
          end: formatDate(closure.end_date, { locale }),
          notice: localized(closure, 'notice', locale),
        })}
      </p>
    </div>
  );
}
