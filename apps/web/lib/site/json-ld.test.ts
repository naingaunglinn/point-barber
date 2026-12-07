import { describe, expect, it } from 'vitest';

import { branchPage, site } from '../../test/site-fixtures';
import { hairSalonLd, organizationLd, safeJsonForScript } from './json-ld';

// add-public-website-pages task 7.2 — spec "Branch and home pages carry schema.org data" (FE-SEO-03 · design D10 · R9).
describe('safeJsonForScript', () => {
  it('writes < > & U+2028 and U+2029 as escapes and still parses back to the value', () => {
    const value = { a: '</script><b>&amp;', b: 'x y z' };
    const text = safeJsonForScript(value);
    for (const raw of ['<', '>', '&', ' ', ' ']) expect(text).not.toContain(raw);
    for (const escape of ['\\u003c', '\\u003e', '\\u0026', '\\u2028', '\\u2029']) {
      expect(text).toContain(escape);
    }
    expect(JSON.parse(text)).toEqual(value);
  });
});

describe('hairSalonLd', () => {
  it('Scenario: Opening hours in JSON-LD — seven entries 09:00 – 21:00 and TikTok in sameAs', () => {
    const data = hairSalonLd(branchPage(), site(), 'en');
    expect(data['@type']).toBe('HairSalon');
    expect(data.openingHoursSpecification).toHaveLength(7);
    expect(data.openingHoursSpecification[0]).toEqual({
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: 'Monday',
      opens: '09:00',
      closes: '21:00',
    });
    expect(data.sameAs).toContain('https://www.tiktok.com/@point.test');
    expect(data.sameAs).not.toContain('09 400 000 111');
  });

  it('name, address with country MM, telephone, url and geo', () => {
    const data = hairSalonLd(branchPage(), site(), 'en');
    expect(data.name).toBe('Point Barbershop — Point 3.0');
    expect(data.url).toBe('https://point.test/en/branches/B3');
    expect(data.telephone).toBe('+95977000003');
    expect(data.address).toEqual({
      '@type': 'PostalAddress',
      streetAddress: 'No. 3, Example Road',
      addressCountry: 'MM',
    });
    expect(data.geo).toEqual({ '@type': 'GeoCoordinates', latitude: 16.8409, longitude: 96.1735 });
  });

  it('geo only when set, and a closed day has no entry', () => {
    const data = hairSalonLd(
      branchPage(
        {},
        {
          latitude: null,
          longitude: null,
          hours: [{ day_of_week: 1, is_closed: true, opens_at: null, closes_at: null }],
        },
      ),
      site(),
      'en',
    );
    expect(data.geo).toBeUndefined();
    expect(data.openingHoursSpecification).toEqual([]);
  });

  it('the image is an absolute address on the site origin', () => {
    const base = site();
    const data = hairSalonLd(
      branchPage(),
      { ...base, content: { ...base.content, share_image_url: '/api/v1/public/media/x/original' } },
      'en',
    );
    expect(data.image).toBe('https://point.test/api/v1/public/media/x/original');
  });
});

describe('organizationLd', () => {
  it('the company, its logo, the branches and the same sameAs', () => {
    const base = site();
    const data = organizationLd(
      { ...base, company: { ...base.company, logo_url: '/api/v1/public/media/l/original' } },
      'my',
    );
    expect(data['@type']).toBe('Organization');
    expect(data.name).toBe('ပွိုင့် ဘာဘာရှော့');
    expect(data.url).toBe('https://point.test/my');
    expect(data.logo).toBe('https://point.test/api/v1/public/media/l/original');
    expect(data.subOrganization.map((branch) => branch.url)).toEqual([
      'https://point.test/my/branches/B1',
      'https://point.test/my/branches/B2',
      'https://point.test/my/branches/B3',
    ]);
    expect(data.sameAs).toEqual([
      'https://www.facebook.com/point.test',
      'https://www.tiktok.com/@point.test',
    ]);
  });
});
