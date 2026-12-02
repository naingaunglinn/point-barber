import { notFound } from 'next/navigation';
import { connection } from 'next/server';

import { isLocale } from '@point/i18n';

import { BranchView } from '../../../../../components/site/BranchView';
import { branchCodeOf } from '../../../../../lib/site/branch-code';
import { getBranch } from '../../../../../lib/site/loaders';

// The branch page `/<locale>/branches/<code>` (FE-BR-01 – 06): the data is the cached `P8.PUB.03` answer, tagged
// `branch:<CODE>`. The proxy already sent a lower-case code to its upper-case address (308, design D7); a code that
// cannot be one, an unknown, inactive or hidden branch is the 404 page.
export default async function BranchPage({
  params,
}: Readonly<{ params: Promise<{ locale: string; code: string }> }>) {
  const { locale, code } = await params;
  if (!isLocale(locale)) notFound();
  const branchCode = branchCodeOf(code);
  if (branchCode === null) notFound();
  await connection(); // per request over the cached payload; the build has no API to ask (design D6)
  return <BranchView locale={locale} branch={await getBranch(branchCode)} />;
}
