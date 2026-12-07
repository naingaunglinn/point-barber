import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { createTranslator } from 'next-intl';

import { isLocale, loadMessages } from '@point/i18n';
import { localized } from '@point/shared';

import { BookNoscript } from '../../../../components/site/BookNoscript';
import { BranchView } from '../../../../components/site/BranchView';
import { HomeView } from '../../../../components/site/HomeView';
import { branchCodeOf } from '../../../../lib/site/branch-code';
import { homeBarbers } from '../../../../lib/site/home-barbers';
import { findBranch, getSite } from '../../../../lib/site/loaders';
import { deriveMetadata, pageMetadata } from '../../../../lib/site/page-metadata';

// The booking entry route `/<locale>/book` (FE-BK-00 · FE-IA-01 · FE-IA-03 · D-BKG-01 · design D12): the address
// printed on QR posters and shared on social media. It renders the branch page when `?branch=` names an active
// public branch (letter case ignored), and the home page otherwise — never a 404, so the link of a hidden branch
// still works for #63's booking modal, which opens on this route. The query stays in the address. The one place
// for `<BookingModalHost />` is the `[locale]` layout; this page adds only the no-script message.
type Query = Promise<Record<string, string | string[] | undefined>>;

const branchParam = (query: Record<string, string | string[] | undefined>): string | null => {
  const value = query.branch;
  return branchCodeOf(Array.isArray(value) ? value[0] : value);
};

export async function generateMetadata({
  params,
}: Readonly<{ params: Promise<{ locale: string }> }>): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  await connection();
  const site = await getSite();
  const t = createTranslator({
    locale,
    messages: { site: loadMessages(locale).site },
    namespace: 'site.seo',
  });
  const home = deriveMetadata(site, locale, '/book');
  const title = t('book_title', { company: localized(site.company, 'name', locale) });
  return pageMetadata(site, locale, '/book', { ...home, title });
}

export default async function BookPage({
  params,
  searchParams,
}: Readonly<{ params: Promise<{ locale: string }>; searchParams: Query }>) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const code = branchParam(await searchParams);
  await connection(); // per request over the cached payload; the build has no API to ask (design D6)
  const site = await getSite();
  const branch = code === null ? null : await findBranch(code);
  return (
    <>
      {branch === null ? (
        <HomeView locale={locale} site={site} barbers={await homeBarbers(site)} />
      ) : (
        <BranchView locale={locale} branch={branch} />
      )}
      <BookNoscript locale={locale} branches={site.branches} />
    </>
  );
}
