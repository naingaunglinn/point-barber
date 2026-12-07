'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';

// The tabs of the service page (add-service-catalogue design D11 · AD-SVC-02 · AD-LIST-03): links, so a tab
// has its own address, Back works and `aria-current` marks the open one. Options and Prices are not shown
// (their changes build them).

const TABS = ['details', 'branches', 'website'] as const;

export function ServiceTabs({ id }: Readonly<{ id: string }>) {
  const t = useTranslations('services.tab');
  const pathname = usePathname();
  return (
    <nav aria-label={t('label')} className="border-b border-border" data-testid="service-tabs">
      <ul className="flex gap-1">
        {TABS.map((tab) => {
          const href = `/settings/services/${id}/${tab}`;
          const current = pathname === href;
          return (
            <li key={tab}>
              <Link
                href={href}
                aria-current={current ? 'page' : undefined}
                data-testid={`service-tab-${tab}`}
                className={`flex min-h-11 items-center border-b-2 px-4 text-sm ${
                  current
                    ? 'border-primary font-semibold text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                {t(tab)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
