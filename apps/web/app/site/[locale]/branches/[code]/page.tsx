import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';

import { isLocale } from '@point/i18n';

import { BranchView } from '../../../../../components/site/BranchView';
import { JsonLd } from '../../../../../components/site/JsonLd';
import { branchCodeOf } from '../../../../../lib/site/branch-code';
import { hairSalonLd } from '../../../../../lib/site/json-ld';
import { getBranch, getSite } from '../../../../../lib/site/loaders';
import { deriveMetadata, pageMetadata } from '../../../../../lib/site/page-metadata';

// The branch page `/<locale>/branches/<code>` (FE-BR-01 – 06): the data is the cached `P8.PUB.03` answer, tagged
// `branch:<CODE>`. The proxy already sent a lower-case code to its upper-case address (308, design D7); a code that
// cannot be one, an unknown, inactive or hidden branch is the 404 page. The head comes from `siteMetadata()` with the
// branch (FE-SEO-01), and the page carries one `HairSalon` block (FE-SEO-03).
type Params = Promise<{ locale: string; code: string }>;

async function read({ params }: Readonly<{ params: Params }>) {
  const { locale, code } = await params;
  if (!isLocale(locale)) notFound();
  const branchCode = branchCodeOf(code);
  if (branchCode === null) notFound();
  await connection(); // per request over the cached payload; the build has no API to ask (design D6)
  return { locale, branch: await getBranch(branchCode), site: await getSite() };
}

export async function generateMetadata(props: Readonly<{ params: Params }>): Promise<Metadata> {
  const { locale, branch, site } = await read(props);
  const path = `/branches/${branch.code}`;
  return pageMetadata(site, locale, path, deriveMetadata(site, locale, path, branch));
}

export default async function BranchPage(props: Readonly<{ params: Params }>) {
  const { locale, branch, site } = await read(props);
  return (
    <>
      <JsonLd data={hairSalonLd(branch, site, locale)} />
      <BranchView locale={locale} branch={branch} />
    </>
  );
}
