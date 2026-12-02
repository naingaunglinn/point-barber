import type { MetadataRoute } from 'next';

import { getEnv } from '../../env';

// `/robots.txt` (FE-SEO-05): the site is open to crawlers except the booking manage pages of #63 / #64 (their own
// `noindex` is the second guard), and the sitemap is named.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/*/booking/', '/booking/'] },
    sitemap: `${getEnv().SITE_ORIGIN}/sitemap.xml`,
  };
}
