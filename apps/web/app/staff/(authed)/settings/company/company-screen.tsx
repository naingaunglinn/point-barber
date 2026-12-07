'use client';

import { useTranslations } from 'next-intl';

import type { CompanyDto } from '@point/shared';
import { ErrorState, PageHeader, Skeleton } from '@point/ui';

import { CompanyForm } from '../../../../../components/settings/CompanyForm';
import { CompanyReadOnly } from '../../../../../components/settings/CompanyReadOnly';
import { editsCompany, seesCompany } from '../../../../../components/settings/company-access';
import { screenProblem } from '../../../../../lib/pos/problem';
import { MainQueryState, RefusedPage } from '../../../../../lib/session/main-query-state';
import { useCan } from '../../../../../lib/session/grants';
import { useCompany } from '../../../../../lib/settings/company';

// /settings/company — Settings › Company (organization spec "Settings › Company is shown to holders of a
// company code and editable only with company scope" · AD-PERM-02 / 03 · AD-STATE-01 / 03 / 04 ·
// add-company-profile design D8 · proposal reading 13 · task 4.3): without a `company.*` code the "no
// access" page with a link Home; with company-scope `company.update` the form; with any other `company.*`
// grant the values as text. A slow load shows the skeleton after 400 ms; a failed first load the error
// state with Retry and the short error ID. A failed load in the background (window focus) keeps the
// company already shown, so the form and what was typed into it stay. The page title is the screen's
// name (WCAG 2.4.2).
export function CompanyScreen({
  title,
  onSaved,
}: Readonly<{
  /** The page title and heading; Settings › Company by default. */
  title?: string;
  /** Replaces the toast "Saved." (Website › Company info). */
  onSaved?: (company: CompanyDto) => void;
}> = {}) {
  const t = useTranslations('settings.company');
  const heading = title ?? t('title');
  const can = useCan();
  const sees = seesCompany(can);
  const company = useCompany(sees);
  if (!sees) return <RefusedPage code="forbidden" />;

  let content;
  if (company.data === undefined && company.isError) {
    const { code, request_id } = screenProblem(company.error);
    content = (
      <MainQueryState error={company.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => company.refetch()}
        />
      </MainQueryState>
    );
  } else if (company.data === undefined) {
    content = (
      <div aria-busy="true" data-testid="company-loading">
        <Skeleton shape="row" count={6} />
      </div>
    );
  } else if (editsCompany(can)) {
    content = (
      <CompanyForm
        company={company.data}
        {...(onSaved === undefined ? {} : { onSaved })}
        reload={async () => {
          const { data } = await company.refetch({ throwOnError: true });
          if (data === undefined) throw new Error('GET /v1/company answered no company');
          return data;
        }}
      />
    );
  } else {
    content = <CompanyReadOnly company={company.data} />;
  }

  return (
    <div className="grid w-full gap-6" data-testid="company-screen">
      <title>{heading}</title>
      <PageHeader title={heading} />
      {content}
    </div>
  );
}
