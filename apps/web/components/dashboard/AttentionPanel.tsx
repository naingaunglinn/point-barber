'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';

import { type Mmk } from '@point/shared';
import { ErrorState, MoneyText, Skeleton } from '@point/ui';

import { cardHref } from '../../lib/dashboard/links';
import { useDashboardAttention } from '../../lib/dashboard/queries';
import { screenProblem } from '../../lib/pos/problem';

// *Needs attention* (add-dashboards design D6 · AD-DSH-04 · owner DS5 ★): the API returns every card the caller may see,
// count 0 included; the panel shows only the cards with a count above 0, in the API's order, each opening its list — or
// "Nothing needs attention" when none is left. A failed load shows the error with Retry and leaves the rest of Home alone.
export function AttentionPanel({ branchId }: Readonly<{ branchId: string | undefined }>) {
  const t = useTranslations('dashboard');
  const query = useDashboardAttention(branchId);
  const title = <h2 className="text-lg font-semibold">{t('attention.title')}</h2>;
  if (query.data === undefined && query.isError) {
    return (
      <section className="grid gap-3" data-testid="home-attention">
        {title}
        <ErrorState problem={screenProblem(query.error)} onRetry={() => query.refetch()} />
      </section>
    );
  }
  if (query.data === undefined) {
    return (
      <section className="grid gap-3" data-testid="home-attention">
        {title}
        <Skeleton shape="row" count={2} />
      </section>
    );
  }
  const shown = query.data.items.filter((item) => item.count > 0);
  return (
    <section className="grid gap-3" data-testid="home-attention">
      {title}
      {shown.length === 0 ? (
        <p data-testid="home-attention-empty">{t('attention.empty')}</p>
      ) : (
        <ul className="grid gap-2">
          {shown.map((item) => (
            <li key={item.key}>
              <Link
                href={cardHref(item.link)}
                className="flex min-h-11 items-center justify-between gap-3 rounded-md border border-border p-3 hover:bg-muted"
                data-testid={`home-card-${item.key}`}
              >
                <span>{t(`card.${item.key}`)}</span>
                <span className="flex items-baseline gap-2">
                  {item.amount === null || item.amount === undefined ? null : (
                    <MoneyText amount={BigInt(item.amount) as Mmk} />
                  )}
                  <span className="font-numeric text-lg font-semibold">{item.count}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
