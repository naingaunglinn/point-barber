'use client';

import { useTranslations } from 'next-intl';

import { formatTime } from '@point/shared';
import { useFormat } from '@point/ui';

// "Updated 4:00 PM" from `generated_at` (add-dashboards spec "Home stays fresh and says when it was computed" · AD-DSH-03 ·
// owner DS10 ★): never a number without its time.
export function UpdatedAt({ generatedAt }: Readonly<{ generatedAt: string | undefined }>) {
  const t = useTranslations('dashboard');
  const { locale } = useFormat('UpdatedAt');
  if (generatedAt === undefined) return null;
  return (
    <p className="text-sm text-muted-foreground" data-testid="home-updated">
      {t('updated', { time: formatTime(generatedAt, { locale }) })}
    </p>
  );
}
