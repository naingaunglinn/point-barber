'use client';

import { Eye, EyeOff } from 'lucide-react';
import { useTranslations } from 'next-intl';

// *Public* / *Hidden* of a branch on the website (AD-WEB-02 · AD-A11Y-03): an icon and its text together.
export function WebsiteBranchStatus({ isPublic }: Readonly<{ isPublic: boolean }>) {
  const t = useTranslations('website.status');
  const Icon = isPublic ? Eye : EyeOff;
  return (
    <span
      className="inline-flex items-center gap-1 text-sm"
      data-testid="website-branch-status"
      data-public={isPublic}
    >
      <Icon aria-hidden className="size-4 shrink-0" />
      {isPublic ? t('public') : t('hidden')}
    </span>
  );
}
