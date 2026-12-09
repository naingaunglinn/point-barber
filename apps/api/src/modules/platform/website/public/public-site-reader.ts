import { Injectable } from '@nestjs/common';
import { type PublicSite, toMmtIso, todayMmt } from '@point/shared';

import { Clock } from '../../../../common/clock/clock.js';
import { SettingsReader } from '../../settings/settings-reader.js';
import { SiteContentReader } from '../site-content-reader.js';
import { WebsiteCatalog, WebsiteDirectory } from '../website-ports.js';
import { PublicSummaries } from './public-summaries.js';

// P8.PUB.01 (P8-RULE-13 · FE-HOME-01 · FE-IA-06 · PS3 ★ · PS4 ★ · proposal reading 19): the company, the site
// content, the switches, the public branches, the services overview and the default language.

@Injectable()
export class PublicSiteReader {
  constructor(
    private readonly content: SiteContentReader,
    private readonly directory: WebsiteDirectory,
    private readonly summaries: PublicSummaries,
    private readonly catalog: WebsiteCatalog,
    private readonly settings: SettingsReader,
    private readonly clock: Clock,
  ) {}

  async read(): Promise<PublicSite> {
    const now = this.clock.now();
    const today = todayMmt(now);
    const [{ content, images }, company, branches, services, language] = await Promise.all([
      this.content.readWithImages(),
      this.directory.companyContact(),
      this.directory.publicBranches(),
      this.catalog.servicesForSite(),
      this.settings.effective(['system.default_language']),
    ]);
    const announcement = content.announcement;
    const aboutImage =
      content.about_image === null ? undefined : images.get(content.about_image.attachment_id);
    return {
      company: {
        name_mm: company.name_mm,
        name_en: company.name_en,
        logo_url: company.logo_url,
        phone: company.phone,
        email: company.email,
        address_mm: company.address_mm,
        address_en: company.address_en,
        website_url: company.website_url,
        social_links: company.social_links,
      },
      content: {
        hero_title: content.hero_title,
        hero_subtitle: content.hero_subtitle,
        cover_image_url: content.cover_image?.url ?? null,
        share_image_url: content.share_image?.url ?? null,
        share_image_width: null,
        share_image_height: null,
        seo_title: content.seo_title,
        seo_description: content.seo_description,
        about_title: content.about_title,
        about_text: content.about_text,
        about_image_url: content.about_image?.url ?? null,
        about_image_width: aboutImage?.width ?? null,
        about_image_height: aboutImage?.height ?? null,
        gallery: content.gallery.map((item) => ({
          image_url: item.url,
          width: images.get(item.attachment_id)?.width ?? null,
          height: images.get(item.attachment_id)?.height ?? null,
          caption_mm: item.caption_mm,
          caption_en: item.caption_en,
        })),
        announcement:
          announcement !== null &&
          announcement.start_date <= today &&
          today <= announcement.end_date
            ? {
                text_mm: announcement.text_mm,
                text_en: announcement.text_en ?? null,
                start_date: announcement.start_date,
                end_date: announcement.end_date,
              }
            : null,
      },
      toggles: { show_prices: content.show_prices, show_barbers: content.show_barbers },
      branches: await this.summaries.of(branches, today),
      services,
      default_language: language['system.default_language'] === 2 ? 'en' : 'my',
      site_origin: content.site_origin,
      server_time: toMmtIso(now),
    };
  }
}
