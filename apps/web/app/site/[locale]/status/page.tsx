import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';

import { isLocale } from '@point/i18n';

import { StatusView } from '../../../../components/site/StatusView';
import { getSystemStatus } from '../../../../lib/site/loaders';

// `/<locale>/status` (FE-SYS-03 · owner PS7 ★): the state of the service from `GET /api/v1/system/status`, read on
// every request — never cached — and kept out of search results.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function StatusPage({
  params,
}: Readonly<{ params: Promise<{ locale: string }> }>) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  await connection();
  return <StatusView locale={locale} status={await getSystemStatus()} />;
}
