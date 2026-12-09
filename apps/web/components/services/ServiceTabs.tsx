'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';

import { usePriceAccess } from '../../lib/prices/access';

// The tabs of the service page (add-service-catalogue design D11 · AD-SVC-02 · AD-LIST-03): links, so a tab
// has its own address, Back works and `aria-current` marks the open one. Prices sits between Branches and
// Website, shown only to a caller holding a `price.*` code (add-service-prices task 8.2 · owner SP7); Options
// is not shown yet (add-option-services builds it and puts its tab before Prices).

const TABS = ['details', 'branches', 'prices', 'website'] as const;

export function ServiceTabs({ id }: Readonly<{ id: string }>) {
  const t = useTranslations('services.tab');
  const pathname = usePathname();
  const prices = usePriceAccess().any;
  return (
    <nav aria-label={t('label')} className="border-b border-border" data-testid="service-tabs">
      <ul className="flex gap-1">
        {TABS.filter((tab) => tab !== 'prices' || prices).map((tab) => {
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
