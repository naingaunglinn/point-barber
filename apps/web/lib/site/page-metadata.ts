import type { Metadata } from 'next';

import { LOCALES, type Locale } from '@point/i18n';
import { siteMetadata, type PublicSite, type SiteMetadata } from '@point/shared';

// The `<head>` of a public page (FE-SEO-01 – 02 · FE-SEO-04 · design D10): the title, description and share image come
// from the one derivation `siteMetadata()` (the same function as the staff share preview — the two never differ),
// and the page adds the canonical address and the `hreflang` set (`my`, `en`, `x-default` → the bare path).

/** The share image of the payload as `siteMetadata()` wants it: an absolute URL with its size, or none. */
export function shareImageOf(site: PublicSite) {
  const {
    share_image_url: url,
    share_image_width: width,
    share_image_height: height,
  } = site.content;
  return url === null || width === null || height === null
    ? null
    : { url: `${site.site_origin}${url}`, width, height };
}

/** The derivation for `path` (`/`, `/branches/<code>`) in `locale`; the branch page passes its branch. */
export function deriveMetadata(
  site: PublicSite,
  locale: Locale,
  path: string,
  branch?: NonNullable<Parameters<typeof siteMetadata>[0]['branch']>,
): SiteMetadata {
  return siteMetadata({
    siteOrigin: site.site_origin,
    locale,
    path,
    company: site.company,
    content: site.content,
    shareImage: shareImageOf(site),
    branch,
  });
}

/**
 * Next's `Metadata` of a page: `meta` is the derivation (its `title` may be replaced, as `/book` does), `path` the
 * page's bare path (`/` for the home page, `/book`, `/branches/B3`).
 */
export function pageMetadata(
  site: PublicSite,
  locale: Locale,
  path: string,
  meta: SiteMetadata,
): Metadata {
  const bare = path === '/' ? '' : path;
  const languages: Record<string, string> = Object.fromEntries(
    LOCALES.map((language) => [language, `${site.site_origin}/${language}${bare}`]),
  );
  languages['x-default'] = `${site.site_origin}${path}`;
  const images = meta.image === null ? undefined : [meta.image];
  return {
    title: meta.title,
    ...(meta.description === null ? {} : { description: meta.description }),
    alternates: { canonical: meta.url, languages },
    openGraph: {
      type: 'website',
      url: meta.url,
      title: meta.title,
      siteName: meta.siteName,
      locale: locale === 'my' ? 'my_MM' : 'en_US',
      ...(meta.description === null ? {} : { description: meta.description }),
      ...(images === undefined ? {} : { images }),
    },
    twitter: {
      card: 'summary_large_image',
      title: meta.title,
      ...(meta.description === null ? {} : { description: meta.description }),
      ...(images === undefined ? {} : { images: images.map((image) => image.url) }),
    },
  };
}
