import { notFound } from 'next/navigation';
import { Suspense } from 'react';

import { REPORT_KEYS, REPORT_SLUG } from '@point/shared';

import { ReportScreen } from '../../../../../components/reports/ReportScreen';

// /reports/<slug> — one report on the report screen (add-reports-sales design D14): the slug of AD-RPT-04 names the
// report; a slug that is none is not found. The screen reads its filters from the address, so it renders inside a
// Suspense boundary (Next.js `useSearchParams`).
export default async function ReportPage({
  params,
}: {
  readonly params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const key = REPORT_KEYS.find((candidate) => REPORT_SLUG[candidate] === slug);
  if (key === undefined) notFound();
  return (
    <Suspense>
      <ReportScreen reportKey={key} />
    </Suspense>
  );
}
