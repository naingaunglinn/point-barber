import type { MetadataRoute } from 'next';
import { connection } from 'next/server';

import { LOCALES } from '@point/i18n';

import { getEnv } from '../../env';
import { getBranches } from '../../lib/site/loaders';

// `/sitemap.xml` (FE-SEO-05 · design D7): the home page, the booking entry page and every public branch page, in both
// languages. A branch hidden from the website is not in the list of `P8.PUB.02`, so it is not here. Read per request
// over the cached branch list — the build has no API to ask.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const { SITE_ORIGIN } = getEnv();
  const { items } = await getBranches();
  return LOCALES.flatMap((locale) => [
    { url: `${SITE_ORIGIN}/${locale}` },
    { url: `${SITE_ORIGIN}/${locale}/book` },
    ...items.map((branch) => ({ url: `${SITE_ORIGIN}/${locale}/branches/${branch.code}` })),
  ]);
}
