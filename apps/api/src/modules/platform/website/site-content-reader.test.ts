import { describe, expect, it } from 'vitest';

import type { StoredSetting } from '../settings/resolve.js';
import { LIVE_WITHIN_SECONDS, siteContentOf } from './site-content-reader.js';

// add-website-management task 5.1 — `SiteContentReader` (P8.WEB.01 / 02 · P8-RULE-11 · design D4 ·
// proposal reading 9): the thirteen keys with their Part 8 §17 defaults, the newest row's `updated_at` /
// `updated_by`, `site_origin` and `live_within_seconds`; the cover and share images stay null until part A6.
// change-home-page-design tasks 2.2 / 2.5 add the About image and the gallery: mapped through the live image
// rows of the `site` entity, in stored order, an item whose row is not live left out.
const ZIN = '0199a3f2-0000-7000-8002-00000000e001';
const HNIN = '0199a3f2-0000-7000-8002-00000000e002';
const names = new Map([
  [ZIN, 'ဦးကျော်ဇင်'],
  [HNIN, 'မနှင်း'],
]);
const options = { siteOrigin: 'https://point.test', names };

const row = (key: string, value: unknown, at: string, by = ZIN): StoredSetting => ({
  id: `0199a3f2-0000-7000-8000-${String(key.length).padStart(12, '0')}`,
  key,
  branch_id: null,
  value,
  updated_at: new Date(at),
  updated_by_user_id: by,
});

describe('add-website-management · SiteContentReader (task 5.1)', () => {
  it('Scenario: Defaults without rows — Part 8 §17 defaults, no save yet', () => {
    expect(siteContentOf([], options)).toStrictEqual({
      hero_title: { mm: '', en: null },
      hero_subtitle: { mm: '', en: null },
      cover_image: null,
      share_image: null,
      seo_title: null,
      seo_description: null,
      announcement: null,
      show_prices: false,
      show_barbers: false,
      about_title: { mm: '', en: null },
      about_text: { mm: '', en: null },
      about_image: null,
      gallery: [],
      site_origin: 'https://point.test',
      updated_at: null,
      updated_by: null,
      live_within_seconds: LIVE_WITHIN_SECONDS,
    });
    expect(LIVE_WITHIN_SECONDS).toBe(10);
  });

  it('a stored row replaces its key only; the newest row gives updated_at and updated_by', () => {
    const content = siteContentOf(
      [
        row('site.hero_title', { mm: 'ပွိုင့်', en: 'Point' }, '2026-10-05T03:30:00.000Z'),
        row('site.show_prices', true, '2026-10-05T03:35:00.000Z', HNIN),
        row('site.seo_title', { mm: 'ခေါင်းစဉ်', en: null }, '2026-10-05T03:31:00.000Z'),
      ],
      options,
    );
    expect(content).toMatchObject({
      hero_title: { mm: 'ပွိုင့်', en: 'Point' },
      hero_subtitle: { mm: '', en: null },
      seo_title: { mm: 'ခေါင်းစဉ်', en: null },
      show_prices: true,
      show_barbers: false,
      updated_at: '2026-10-05T10:05:00.000+06:30',
      updated_by: { user_id: HNIN, display_name: 'မနှင်း' },
    });
  });

  it('a user without a known name has an empty display name, never a missing member', () => {
    const content = siteContentOf([row('site.show_barbers', true, '2026-10-05T03:30:00.000Z')], {
      siteOrigin: 'https://point.test',
      names: new Map(),
    });
    expect(content.updated_by).toStrictEqual({ user_id: ZIN, display_name: '' });
  });

  it('the announcement and the two image members are read as stored or null', () => {
    const announcement = {
      text_mm: 'ဒီနေ့ ညနေ ၆ နာရီ ပိတ်ပါမယ်',
      text_en: 'Closing at 6:00 PM today',
      start_date: '2026-10-05',
      end_date: '2026-10-05',
    };
    const content = siteContentOf(
      [row('site.announcement', announcement, '2026-10-05T03:30:00.000Z')],
      options,
    );
    expect(content.announcement).toStrictEqual(announcement);
    expect([content.cover_image, content.share_image]).toStrictEqual([null, null]);
  });

  // change-home-page-design design D6.
  describe('the About image and the gallery', () => {
    const A1 = '0199a3f2-0000-7000-8000-0000000000a1';
    const [G1, G2, G3] = [
      '0199a3f2-0000-7000-8000-0000000000b1',
      '0199a3f2-0000-7000-8000-0000000000b2',
      '0199a3f2-0000-7000-8000-0000000000b3',
    ] as const;
    const live = (...ids: string[]) =>
      new Map(ids.map((id) => [id, { width: 1200, height: 900 }] as const));
    const stored = [
      row('site.about_attachment_id', A1, '2026-10-05T03:30:00.000Z'),
      row(
        'site.gallery',
        [
          { attachment_id: G3, caption_mm: '', caption_en: null },
          { attachment_id: G1, caption_mm: 'ညှပ်ပြီး ပုံ ၁', caption_en: 'Cut 1' },
          { attachment_id: G2, caption_mm: '', caption_en: null },
        ],
        '2026-10-05T03:31:00.000Z',
      ),
    ];

    it('maps the stored About image and the gallery, in stored order, to the stable media paths', () => {
      const content = siteContentOf(stored, { ...options, images: live(A1, G1, G2, G3) });
      expect(content.about_image).toStrictEqual({
        attachment_id: A1,
        url: `/api/v1/public/media/${A1}/original`,
      });
      expect(content.gallery.map((item) => item.attachment_id)).toStrictEqual([G3, G1, G2]);
      expect(content.gallery[1]).toStrictEqual({
        attachment_id: G1,
        url: `/api/v1/public/media/${G1}/original`,
        caption_mm: 'ညှပ်ပြီး ပုံ ၁',
        caption_en: 'Cut 1',
      });
    });

    it('leaves out an About image and gallery items whose rows are not live', () => {
      const content = siteContentOf(stored, { ...options, images: live(G1, G3) });
      expect(content.about_image).toBeNull();
      expect(content.gallery.map((item) => item.attachment_id)).toStrictEqual([G3, G1]);
    });

    it('shows no image without the live rows (the default)', () => {
      const content = siteContentOf(stored, options);
      expect([content.about_image, content.gallery]).toStrictEqual([null, []]);
    });
  });
});
