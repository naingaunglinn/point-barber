'use client';

import { useTranslations } from 'next-intl';
import { useState, type KeyboardEvent } from 'react';

import type { CustomerDto } from '@point/shared';
import {
  DataText,
  ErrorState,
  LockBanner,
  PageHeader,
  Skeleton,
  TABLET,
  toast,
  useGuardedRouter,
  useMinWidth,
  useNow,
} from '@point/ui';

import { useCustomerActions } from '../../../../../components/customers/CustomerActions';
import { CustomerEditSheet } from '../../../../../components/customers/CustomerEditSheet';
import { CustomerOverview } from '../../../../../components/customers/CustomerOverview';
import { CustomerStatusBadge } from '../../../../../components/customers/CustomerStatusBadge';
import { CustomerTimeline } from '../../../../../components/customers/CustomerTimeline';
import { useCustomerAccess } from '../../../../../lib/customers/access';
import { phoneText } from '../../../../../lib/customers/format';
import { useCustomer, useUpdateCustomer } from '../../../../../lib/customers/queries';
import { screenProblem } from '../../../../../lib/pos/problem';
import { MainQueryState, RefusedPage } from '../../../../../lib/session/main-query-state';

// /customers/[id] — a customer (add-customer-management spec "The customer page shows the profile, the
// statistics and the history" · AD-CUS-02 · AD-DET-01 · AD-DET-02 · AD-VIS-12 · AD-STATE-01 … 04 · design
// D11 · task 4.6): a full page whose header shows the name (no avatar — a Myanmar name has no initials), the
// grouped phone — a `tel:` link below 768 px — and the muted badge of an INACTIVE or archived customer; an
// archived customer also shows the banner. Overview shows the notes and the five statistics; History the
// timeline (task 4.7). The header's actions — Edit (a sheet), Deactivate / Re-activate, Archive and
// Restore — follow the holder's codes and the customer's state (tasks 4.8 / 4.9).
// Without a customer code the forbidden page; an unknown id is the API's 404. A failed first load shows
// the error state with Retry; a failed load in the background (window focus) keeps the customer shown.

function Phone({ customer }: Readonly<{ customer: CustomerDto }>) {
  const t = useTranslations('customer');
  const wide = useMinWidth(TABLET);
  const text = phoneText(customer.phone_normalized);
  if (wide) return <DataText>{text}</DataText>;
  return (
    <a
      href={`tel:${customer.phone_normalized}`}
      className="font-semibold text-primary underline"
      aria-label={`${t('detail.call')} ${text}`}
    >
      {text}
    </a>
  );
}

type Tab = 'overview' | 'history';
const TABS: readonly Tab[] = ['overview', 'history'];

/** Overview / History: a tab list, arrow keys move between the tabs; only the shown panel is mounted. */
function Tabs({ customer }: Readonly<{ customer: CustomerDto }>) {
  const t = useTranslations('customer');
  // The statistics are computed on every read, so the tile's "updated" time is the app's clock now.
  const now = useNow();
  const [tab, setTab] = useState<Tab>('overview');
  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    setTab(TABS[(TABS.indexOf(tab) + step + TABS.length) % TABS.length] ?? tab);
  };
  return (
    <div className="grid gap-6">
      <div role="tablist" className="flex gap-2 border-b border-border" onKeyDown={onKeyDown}>
        {TABS.map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            id={`customer-tab-${name}`}
            aria-selected={tab === name}
            aria-controls="customer-tabpanel"
            tabIndex={tab === name ? 0 : -1}
            data-testid={`customer-tab-${name}`}
            className="-mb-px min-h-12 border-b-2 border-transparent px-4 font-semibold text-muted-foreground aria-selected:border-primary aria-selected:text-foreground md:min-h-10"
            onClick={() => setTab(name)}
          >
            {t(`detail.tab.${name}`)}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="customer-tabpanel" aria-labelledby={`customer-tab-${tab}`}>
        {tab === 'overview' ? (
          <CustomerOverview customer={customer} updatedAt={now.toISOString()} />
        ) : (
          <CustomerTimeline customerId={customer.id} />
        )}
      </div>
    </div>
  );
}

function Detail({
  customer,
  reload,
}: Readonly<{ customer: CustomerDto; reload: () => Promise<unknown> }>) {
  const t = useTranslations('customer');
  const router = useGuardedRouter();
  const [editing, setEditing] = useState(false);
  const update = useUpdateCustomer(customer.id);
  const { actions, dialog, alert } = useCustomerActions(customer, () => setEditing(true));
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6" data-testid="customer-header">
      <title>{customer.name}</title>
      <PageHeader
        title={customer.name}
        secondary={actions}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Phone customer={customer} />
            <CustomerStatusBadge
              status={customer.status}
              archived={customer.archived_at !== null}
              data-testid="customer-status-badge"
            />
          </span>
        }
      />
      {customer.archived_at === null ? null : <LockBanner message={t('detail.archivedBanner')} />}
      {alert}
      <Tabs customer={customer} />
      {dialog}
      <CustomerEditSheet
        customer={customer}
        open={editing}
        onOpenChange={setEditing}
        save={(body) => update.mutateAsync(body)}
        reload={reload}
        onOpen={(id) => router.push(`/customers/${id}`)}
        onSaved={() => {
          toast.success(t('toast.saved'));
          setEditing(false);
        }}
      />
    </div>
  );
}

function CustomerPage({ id }: Readonly<{ id: string }>) {
  const customer = useCustomer(id);
  if (customer.data === undefined && customer.isError) {
    const { code, request_id } = screenProblem(customer.error);
    return (
      <MainQueryState error={customer.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => customer.refetch()}
        />
      </MainQueryState>
    );
  }
  if (customer.data === undefined) {
    return (
      <div aria-busy="true" data-testid="customer-loading">
        <Skeleton shape="row" count={6} />
      </div>
    );
  }
  return (
    <Detail customer={customer.data} reload={() => customer.refetch({ throwOnError: true })} />
  );
}

/** The page: without a customer code the forbidden page, and no request is made. */
export function CustomerScreen({ id }: Readonly<{ id: string }>) {
  const access = useCustomerAccess();
  if (!access.any) return <RefusedPage code="forbidden" />;
  return <CustomerPage id={id} />;
}
