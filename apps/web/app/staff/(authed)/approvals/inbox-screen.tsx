'use client';

import { useTranslations } from 'next-intl';
import { type KeyboardEvent, useState } from 'react';

import { Button, CountBadge, EmptyState, PageHeader, Skeleton } from '@point/ui';

import { useInboxTabCount } from '../../../../lib/inbox/counts';
import { InboxListBoundary } from '../../../../lib/inbox/list-boundary';
import { type InboxTab, useInboxTabs } from '../../../../lib/inbox/registry';
import { RefusedPage } from '../../../../lib/session/main-query-state';

// /approvals — the approvals inbox shell (add-notifications-inbox spec "The approvals inbox is a shell
// where each change registers its tab" · AD-NTF-04 · AD-NTF-05 · AD-STATE-01 … 04 · AD-PERF-03 · design
// D12): the tab strip (`role="tablist"`, one tab per visible registered tab with its count and the test id
// `inbox-tab-<key>`), the first tab open, and the open tab's list below. The shell holds no business rule.
// With no visible tab the 403 page. The counts come from the tabs' own `useCount()` (see lib/inbox).

type Translate = (key: string, values?: Record<string, string | number>) => string;

function InboxTabButton({
  tab,
  active,
  onSelect,
  onKeyDown,
}: Readonly<{
  tab: InboxTab;
  active: boolean;
  onSelect: () => void;
  onKeyDown: (event: KeyboardEvent) => void;
}>) {
  const t = useTranslations('inbox');
  const tAny = useTranslations() as unknown as Translate;
  const count = useInboxTabCount(tab.key);
  const label = tAny(tab.labelKey);
  return (
    <Button
      variant="ghost"
      role="tab"
      id={`inbox-tab-${tab.key}`}
      aria-selected={active}
      aria-controls="inbox-tabpanel"
      aria-label={count === undefined ? label : t('tab.count', { label, count })}
      tabIndex={active ? 0 : -1}
      data-testid={`inbox-tab-${tab.key}`}
      className="-mb-px rounded-b-none border-b-2 border-transparent text-muted-foreground aria-selected:border-primary aria-selected:text-foreground"
      onKeyDown={onKeyDown}
      onClick={onSelect}
    >
      <span>{label}</span>
      {count === undefined ? (
        <span className="ms-2 inline-block w-5" data-testid={`inbox-tab-${tab.key}-loading`}>
          <Skeleton shape="text" />
        </span>
      ) : (
        <span className="relative ms-2 inline-block size-4" data-slot="tab-count">
          <CountBadge count={count} />
        </span>
      )}
    </Button>
  );
}

function ActivePanel({ tab }: Readonly<{ tab: InboxTab }>) {
  const t = useTranslations('inbox');
  const tCommon = useTranslations('common');
  const count = useInboxTabCount(tab.key);
  const { List } = tab;
  return (
    <div role="tabpanel" id="inbox-tabpanel" aria-labelledby={`inbox-tab-${tab.key}`}>
      {count === 0 ? (
        <div data-testid="inbox-empty">
          <EmptyState title={t('empty')} />
        </div>
      ) : (
        <InboxListBoundary message={t('loadError')} retryLabel={tCommon('action.retry')}>
          <List />
        </InboxListBoundary>
      )}
    </div>
  );
}

export function InboxScreen() {
  const t = useTranslations('inbox');
  const tabs = useInboxTabs();
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  if (tabs.length === 0) return <RefusedPage code="forbidden" />;
  const active = tabs.find((tab) => tab.key === chosen) ?? tabs[0];
  if (active === undefined) return <RefusedPage code="forbidden" />;
  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const index = tabs.indexOf(active);
    setChosen(tabs[(index + step + tabs.length) % tabs.length]?.key);
  };
  return (
    <div className="grid gap-4">
      <PageHeader title={t('title')} />
      <div role="tablist" className="flex gap-2 overflow-x-auto border-b border-border">
        {tabs.map((tab) => (
          <InboxTabButton
            key={tab.key}
            tab={tab}
            active={tab.key === active.key}
            onSelect={() => setChosen(tab.key)}
            onKeyDown={onKeyDown}
          />
        ))}
      </div>
      <ActivePanel key={active.key} tab={active} />
    </div>
  );
}
