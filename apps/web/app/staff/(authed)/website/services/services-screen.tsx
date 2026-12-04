'use client';

import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import type { Locale } from '@point/i18n';
import { localized, type ServiceListItemDto } from '@point/shared';
import { EmptyState, ErrorState, PageHeader, Pagination, Skeleton, usePagedList } from '@point/ui';

import { screenProblem } from '../../../../../lib/pos/problem';
import { useServiceAccess } from '../../../../../lib/services/access';
import { fetchServicesPage } from '../../../../../lib/services/queries';
import { MainQueryState, RefusedPage } from '../../../../../lib/session/main-query-state';

// /website/services — Website › Services on the website (spec "Team, services, company info and booking QR screens
// reuse their owners' forms" · AD-WEB-02 · P2.SVC.01 / 04 · design D15 · task 8.2): every service of the catalogue
// with its *On the website* state, each linking to the Website tab of its service page (AD-SVC-02 — the page of
// `add-service-catalogue`; its tabs are routes `/settings/services/<id>/details`, `/branches` and `/website` (design D11)). The
// list is the services list of Settings, read page by page. A holder of a service code (`service.view⁺`) opens it;
// anyone else gets the 403 page and no request is made.
export function WebsiteServicesScreen() {
  const access = useServiceAccess();
  return access.any ? <ServicesOnWebsite /> : <RefusedPage code="forbidden" />;
}

function ServicesOnWebsite() {
  const t = useTranslations('website');
  const locale = useLocale() as Locale;
  // Retry asks for the first page again: a new key restarts the list.
  const [attempt, setAttempt] = useState(0);
  const list = usePagedList<ServiceListItemDto>({
    fetchPage: (request) => fetchServicesPage({}, request),
    resetKey: String(attempt),
  });
  let content;
  if (list.items.length === 0 && list.error !== null) {
    const { code, request_id } = screenProblem(list.error);
    content = (
      <MainQueryState error={list.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => setAttempt(attempt + 1)}
        />
      </MainQueryState>
    );
  } else if (list.loading && list.items.length === 0) {
    content = (
      <div aria-busy="true" data-testid="website-services-loading">
        <Skeleton shape="row" count={4} />
      </div>
    );
  } else if (list.items.length === 0) {
    content = <EmptyState title={t('services.empty')} />;
  } else {
    content = (
      <ul
        className="grid divide-y divide-border rounded-md border border-border"
        data-testid="website-services"
      >
        {list.items.map((service) => (
          <li
            key={service.id}
            className="flex flex-wrap items-center justify-between gap-2 p-4"
            data-testid={`website-service-${service.id}`}
          >
            <Link
              className="font-semibold underline"
              href={`/settings/services/${service.id}/website`}
            >
              {localized(service, 'name', locale)}
            </Link>
            <span
              className={
                service.show_on_website
                  ? 'rounded-sm bg-primary px-2 py-0.5 text-sm text-primary-foreground'
                  : 'rounded-sm bg-muted px-2 py-0.5 text-sm text-muted-foreground'
              }
              data-testid="website-service-state"
            >
              {service.show_on_website ? t('services.on_website') : t('services.not_shown')}
            </span>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6" data-testid="website-services-screen">
      <title>{t('nav.services')}</title>
      <PageHeader title={t('nav.services')} />
      {content}
      <Pagination list={list} />
    </div>
  );
}
