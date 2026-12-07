'use client';

import { useTranslations } from 'next-intl';

import { useLiveToast } from '../../../../../lib/website/live-toast';
import { useWebsiteAccess } from '../../../../../lib/website/access';
import { useWebsite } from '../../../../../lib/website/queries';
import { CompanyScreen } from '../../settings/company/company-screen';

// /website/company — Website › Company info (spec "Team, services, company info and booking QR screens reuse
// their owners' forms" · AD-WEB-02 · P1.CO.02 · `add-company-profile` Non-goals · design D15 · task 8.2): the
// company form of Settings › Company, read-only without company-scope `company.update`, under the title
// "Company info". Its save raises the website's toast "Saved — live on the website within a few seconds" with
// *View on website* (the site address comes from the overview; a user with no website code gets the sentence
// alone) instead of the plain "Saved." of Settings.
export function WebsiteCompanyScreen() {
  const t = useTranslations('website');
  const access = useWebsiteAccess();
  const overview = useWebsite(access.any);
  const liveToast = useLiveToast();
  return (
    <CompanyScreen title={t('nav.company')} onSaved={() => liveToast(overview.data?.site_origin)} />
  );
}
