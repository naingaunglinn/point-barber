'use client';

import { useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import type { PublicBranchSummary } from '@point/shared';

import { BranchCard } from './BranchCard';
import { SectionHeading } from './SectionHeading';

// The branch cards of the home page, one per public branch in code order (FE-HOME-02). The anchor `#branches`
// is what the header's *Branches* and the hero's *Find a branch* scroll to.
export function BranchesSection({
  locale,
  branches,
}: Readonly<{ locale: Locale; branches: readonly PublicBranchSummary[] }>) {
  const t = useTranslations('site.home');
  if (branches.length === 0) return null;
  return (
    <section id="branches" aria-labelledby="branches-title" className="scroll-mt-16">
      <div className="mx-auto flex w-full max-w-[70rem] flex-col gap-4 px-4 py-8">
        <SectionHeading id="branches-title">{t('branches_title')}</SectionHeading>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[...branches]
            .sort((a, b) => a.code.localeCompare(b.code))
            .map((branch) => (
              <BranchCard key={branch.code} locale={locale} branch={branch} />
            ))}
        </div>
      </div>
    </section>
  );
}
