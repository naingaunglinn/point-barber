import { randomUUID } from 'node:crypto';

import { publicBarberListSchema, publicBranchSchema, publicSiteSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { RateLimiter } from '../src/modules/platform/index.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-public-website-pages tasks 2.1 – 2.6 — P8.PUB.01 / 03 / 04 (P8-RULE-13 · PS3 ★ · PS4 ★ · FE-HOME-03 ·
// FE-BR-03 · D-SVC-05 · D-SCH-01 · owner PS2 = B). Monday 05/Oct/2026 10:00 AM MMT, the fixture of
// docs/plan/spec-fixtures.md §3 plus Hair colour (fixture 110: B3, the Colour × Length grid).
const { B1, B2, B3 } = FIXTURE_IDS.branches;
const { users, employees, services } = FIXTURE_IDS;
const mmt = (local: string) => new Date(`${local}+06:30`);
const date = (day: string) => new Date(`${day}T00:00:00Z`);

let s: SeededApp;
let companyId = '';
// Hair colour is fixture module 110 (add-option-services): OPTIONS, sold at B3 for 90 minutes, Colour × Length,
// five of the six combinations priced from 01/Sep/2026 — Brown · Long is not sold.
const { values } = FIXTURE_IDS.hairColour;
const vid = (name: 'Black' | 'Brown' | 'Short' | 'Medium' | 'Long'): string =>
  values[name.toUpperCase() as 'BLACK' | 'BROWN' | 'SHORT' | 'MEDIUM' | 'LONG'];

const setSetting = async (key: string, value: unknown) => {
  const row = await s.prisma.settings.findFirst({
    where: { company_id: companyId, key, branch_id: null },
    select: { id: true },
  });
  const json = JSON.stringify(value);
  if (row === null) {
    await s.prisma.settings.create({
      data: {
        id: randomUUID(),
        company_id: companyId,
        key,
        value: JSON.parse(json),
        updated_by_user_id: users.E001,
      },
    });
  } else
    await s.prisma.settings.update({ where: { id: row.id }, data: { value: JSON.parse(json) } });
};

beforeAll(async () => {
  s = await seededApp(mmt('2026-10-05T10:00:00'));
  companyId = (await s.prisma.companies.findFirstOrThrow({ select: { id: true } })).id;
}, 90_000);
afterAll(() => s.close());
beforeEach(() => s.app.get(RateLimiter).reset());

const site = async () => publicSiteSchema.parse((await s.raw.get('/api/v1/public/site')).body);
const branch = async (code = 'B3') =>
  publicBranchSchema.parse((await s.raw.get(`/api/v1/public/branches/${code}`)).body);
const itemNames = (groups: { items: { name_en: string | null }[] }[]) =>
  groups.flatMap((group) => group.items.map((item) => item.name_en));

describe('add-public-website-pages · P8.PUB.01 · The site payload', () => {
  it('Scenario: The fixture site', async () => {
    const payload = await site();
    expect(payload.branches.map((row) => row.code)).toStrictEqual(['B1', 'B2', 'B3']);
    const b3 = payload.branches.find((row) => row.code === 'B3');
    expect(b3?.hours).toHaveLength(7);
    expect(b3?.hours.every((day) => day.opens_at === '09:00')).toBe(true);
    expect(b3?.booking_url).toBe('/book?branch=B3');
    expect(payload).toMatchObject({
      site_origin: 'https://point.test',
      server_time: '2026-10-05T10:00:00+06:30',
      toggles: { show_prices: false, show_barbers: false },
      default_language: 'my',
      content: { share_image_url: null, share_image_width: null, share_image_height: null },
    });
  });

  // change-home-page-design task 2.5 — spec "The site payload carries the About block and the gallery"
  // (P8.PUB.01 v1.8 · design D6): the About texts, the image path with its pixels, the gallery in stored order
  // with captions; an item whose row is not live is left out; the defaults without rows.
  describe('the About block and the gallery', () => {
    const about = {
      title: { mm: 'ဥပမာ ခေါင်းစဉ်', en: 'Example title' },
      text: { mm: 'ဥပမာ About စာ', en: 'Example About text' },
    };
    const photo = async (entity = 'site', entityId = companyId): Promise<string> => {
      const id = randomUUID();
      await s.prisma.attachments.create({
        data: {
          id,
          company_id: companyId,
          entity_type: entity,
          entity_id: entityId,
          kind: 2,
          storage_key: `att/2026/10/${id}/original.jpg`,
          file_name: 'photo.jpg',
          mime_type: 'image/jpeg',
          size_bytes: 1_000n,
          uploaded_by_user_id: users.E001,
          uploaded_at: mmt('2026-10-05T09:00:00'),
          image_width: 1200,
          image_height: 900,
        },
      });
      return id;
    };
    const item = (id: string, mm = '', en: string | null = null) => ({
      attachment_id: id,
      caption_mm: mm,
      caption_en: en,
    });

    afterEach(async () => {
      // A setting row is never deleted (D-DAT-05 — settings_history keeps a foreign key to it and is append-only):
      // the keys go back to their defaults, which read as "not set".
      await setSetting('site.about_title', { mm: '', en: null });
      await setSetting('site.about_text', { mm: '', en: null });
      await setSetting('site.about_attachment_id', null);
      await setSetting('site.gallery', []);
      // hard-delete: CG-TEST-09 — the site photos of one scenario
      await s.prisma.attachments.deleteMany({
        where: { entity_type: 'site', entity_id: companyId },
      });
    });

    it('Scenario: Defaults without rows — empty texts, no About image, no gallery', async () => {
      expect((await site()).content).toMatchObject({
        about_title: { mm: '', en: null },
        about_text: { mm: '', en: null },
        about_image_url: null,
        about_image_width: null,
        about_image_height: null,
        gallery: [],
      });
    });

    it('Scenario: The About block — texts, the stable path and the pixels 1200 × 900', async () => {
      const a1 = await photo();
      await setSetting('site.about_title', about.title);
      await setSetting('site.about_text', about.text);
      await setSetting('site.about_attachment_id', a1);
      expect((await site()).content).toMatchObject({
        about_title: about.title,
        about_text: about.text,
        about_image_url: `/api/v1/public/media/${a1}/original`,
        about_image_width: 1200,
        about_image_height: 900,
      });
    });

    it('Scenario: The gallery in stored order with captions; a photo whose row is gone is left out', async () => {
      const [g1, g2, g3] = [await photo(), await photo(), await photo()] as [
        string,
        string,
        string,
      ];
      await setSetting('site.gallery', [item(g3), item(g1, 'ညှပ်ပြီး ပုံ ၁', 'Cut 1'), item(g2)]);
      await s.prisma.attachments.update({
        where: { id: g2 },
        data: { deleted_at: mmt('2026-10-05T09:30:00'), deleted_by_user_id: null },
      });
      expect((await site()).content.gallery).toStrictEqual([
        {
          image_url: `/api/v1/public/media/${g3}/original`,
          width: 1200,
          height: 900,
          caption_mm: '',
          caption_en: null,
        },
        {
          image_url: `/api/v1/public/media/${g1}/original`,
          width: 1200,
          height: 900,
          caption_mm: 'ညှပ်ပြီး ပုံ ၁',
          caption_en: 'Cut 1',
        },
      ]);
    });

    it('Scenario: A photo that belongs to another entity is never shown through the site settings', async () => {
      const elsewhere = await photo('products', randomUUID());
      await setSetting('site.about_attachment_id', elsewhere);
      await setSetting('site.gallery', [item(elsewhere)]);
      expect((await site()).content).toMatchObject({ about_image_url: null, gallery: [] });
    });
  });

  it('Scenario: An announcement outside its dates', async () => {
    await setSetting('site.announcement', {
      text_mm: 'ဒီတစ်ပတ် ညနေ ၈ နာရီ ပိတ်ပါမယ်',
      text_en: 'Closing at 8:00 PM this week',
      start_date: '2026-10-06',
      end_date: '2026-10-10',
    });
    expect((await site()).content.announcement).toBeNull();
    s.clock?.set(mmt('2026-10-06T10:00:00'));
    try {
      expect((await site()).content.announcement).toMatchObject({
        text_en: 'Closing at 8:00 PM this week',
      });
    } finally {
      s.clock?.set(mmt('2026-10-05T10:00:00'));
    }
  });

  it('Scenario: The default language', async () => {
    await setSetting('system.default_language', 2);
    expect((await site()).default_language).toBe('en');
    await setSetting('system.default_language', 1);
    expect((await site()).default_language).toBe('my');
  });
});

describe('add-public-website-pages · P8.PUB.01 · The services overview', () => {
  it('Scenario: Prices never in the overview — four items in catalogue order', async () => {
    await setSetting('site.show_prices', true);
    try {
      const payload = await site();
      expect(payload.services[0]?.category.name_en).toBe('Services');
      expect(itemNames(payload.services)).toStrictEqual([
        'Haircut',
        'Shave',
        'Hair wash',
        'Hair colour',
      ]);
      const raw = JSON.stringify(payload.services);
      expect(raw).not.toMatch(/price_amount|home_price_amount|option_grid/);
    } finally {
      await setSetting('site.show_prices', false);
    }
  });

  it('Scenario: A service hidden from the website', async () => {
    await s.prisma.services.update({
      where: { id: services.SHAVE },
      data: { show_on_website: false },
    });
    try {
      expect(itemNames((await site()).services)).not.toContain('Shave');
    } finally {
      await s.prisma.services.update({
        where: { id: services.SHAVE },
        data: { show_on_website: true },
      });
    }
  });

  it('a service sold only at a hidden branch is left out', async () => {
    await s.prisma.branches.update({ where: { id: B3 }, data: { is_public: false } });
    try {
      expect(itemNames((await site()).services)).not.toContain('Hair colour');
    } finally {
      await s.prisma.branches.update({ where: { id: B3 }, data: { is_public: true } });
    }
  });

  it('Scenario: A duration that differs by branch — 30 and 40 minutes', async () => {
    await s.prisma.branch_services.updateMany({
      where: { service_id: services.HAIRCUT, branch_id: B3 },
      data: { duration_minutes: 40 },
    });
    try {
      const haircut = (await site()).services[0]?.items.find((item) => item.name_en === 'Haircut');
      expect(haircut).toMatchObject({
        duration_minutes: null,
        duration_range: { min: 30, max: 40 },
      });
    } finally {
      await s.prisma.branch_services.updateMany({
        where: { service_id: services.HAIRCUT, branch_id: B3 },
        data: { duration_minutes: 30 },
      });
    }
    const same = (await site()).services[0]?.items.find((item) => item.name_en === 'Haircut');
    expect(same).toMatchObject({ duration_minutes: 30, duration_range: null });
  });
});

describe('add-public-website-pages · P8.PUB.03 · Branch services show prices only while the owner shows prices', () => {
  it('Scenario: Prices off — a duration and no price member', async () => {
    const page = await branch();
    expect(page.prices_shown).toBe(false);
    const haircut = page.services[0]?.items.find((item) => item.name_en === 'Haircut');
    expect(haircut?.duration_minutes).toBe(30);
    expect(JSON.stringify(page.services)).not.toMatch(
      /price_amount|price_varies_by_barber|home_price_amount|option_grid/,
    );
    expect(page.home_service).toStrictEqual({ available: false });
  });

  it('Scenario: Prices on — 8,000, varies by barber, the grid of five cells', async () => {
    await setSetting('site.show_prices', true);
    try {
      const page = await branch();
      expect(page.prices_shown).toBe(true);
      const items = page.services.flatMap((group) => group.items);
      expect(items.find((item) => item.name_en === 'Haircut')).toMatchObject({
        price_amount: 8000,
        price_varies_by_barber: true,
      });
      expect(items.find((item) => item.name_en === 'Shave')).toMatchObject({
        price_amount: 3000,
        price_varies_by_barber: false,
      });
      const grid = items.find((item) => item.name_en === 'Hair colour')?.option_grid;
      expect(grid?.cells).toHaveLength(5);
      expect(grid?.groups.map((group) => group.name_en)).toStrictEqual(['Colour', 'Length']);
      const blackShort = grid?.cells.find(
        (cell) => cell.value_ids.join() === [vid('Black'), vid('Short')].join(),
      );
      expect(blackShort).toStrictEqual({
        value_ids: [vid('Black'), vid('Short')],
        price_amount: 25000,
        duration_minutes: 90,
      });
      expect(
        grid?.cells.some((cell) => cell.value_ids.join() === [vid('Brown'), vid('Long')].join()),
      ).toBe(false);
      // B1 has no barber price and does not sell Hair colour.
      const b1 = (await branch('B1')).services.flatMap((group) => group.items);
      expect(b1.find((item) => item.name_en === 'Haircut')).toMatchObject({
        price_amount: 6000,
        price_varies_by_barber: false,
      });
      expect(b1.some((item) => item.name_en === 'Hair colour')).toBe(false);
    } finally {
      await setSetting('site.show_prices', false);
    }
  });

  it('Scenario: Home service at B3 — available, the fee only with prices shown', async () => {
    await setSetting('home_service.transport_fee_amount', 6000);
    await s.prisma.employee_service_eligibilities.updateMany({
      where: { employee_id: employees.E004, branch_id: B3, service_id: services.HAIRCUT },
      data: { home_allowed: true },
    });
    try {
      expect((await branch()).home_service).toStrictEqual({ available: true });
      await setSetting('site.show_prices', true);
      const page = await branch();
      expect(page.home_service).toStrictEqual({ available: true, transport_fee_amount: 6000 });
      expect(
        page.services.flatMap((group) => group.items).find((item) => item.name_en === 'Haircut'),
      ).toMatchObject({ home_price_amount: 8000 });
    } finally {
      await setSetting('site.show_prices', false);
      await s.prisma.employee_service_eligibilities.updateMany({
        where: { employee_id: employees.E004, branch_id: B3, service_id: services.HAIRCUT },
        data: { home_allowed: false },
      });
    }
  });

  it('home service: no row → false; an ended eligibility → false', async () => {
    expect((await branch()).home_service.available).toBe(false);
    await s.prisma.employee_service_eligibilities.updateMany({
      where: { employee_id: employees.E004, branch_id: B3, service_id: services.HAIRCUT },
      data: { home_allowed: true, effective_to: date('2026-09-30') },
    });
    try {
      expect((await branch()).home_service.available).toBe(false);
    } finally {
      await s.prisma.employee_service_eligibilities.updateMany({
        where: { employee_id: employees.E004, branch_id: B3, service_id: services.HAIRCUT },
        data: { home_allowed: false, effective_to: null },
      });
    }
  });
});

describe('add-public-website-pages · P8.PUB.04 · Barbers are public only when the owner shows barbers', () => {
  const barbers = async (query = '') =>
    publicBarberListSchema.parse((await s.raw.get(`/api/v1/public/barbers${query}`)).body).items;

  beforeAll(async () => {
    await s.prisma.employees.update({
      where: { id: employees.E004 },
      data: {
        public_profile: true,
        public_rating: 4.5,
        public_specialty_en: 'Fades and beard trims',
        phone: '09 7800 0004',
        photo_url: `/api/v1/public/media/${randomUUID()}/original`,
      },
    });
    await s.prisma.employees.update({
      where: { id: employees.E005 },
      data: { public_profile: true },
    });
    await s.prisma.employees.update({
      where: { id: employees.E001 },
      data: { public_profile: true },
    });
    const shift = (employee: string, branchId: string, day: string, from: string, to: string) =>
      s.prisma.schedule_shifts.create({
        data: {
          id: randomUUID(),
          employee_id: employee,
          branch_id: branchId,
          shift_date: date(day),
          starts_at: mmt(`${day}T${from}`),
          ends_at: mmt(`${day}T${to}`),
          source: 2,
        },
      });
    await shift(employees.E004, B3, '2026-10-05', '09:00:00', '21:00:00');
    await shift(employees.E001, B1, '2026-10-06', '09:00:00', '12:00:00');
    await shift(employees.E001, B3, '2026-10-06', '13:00:00', '21:00:00');
  });

  it('Scenario: Barbers off — empty, also inside the branch page', async () => {
    expect(await barbers()).toStrictEqual([]);
    expect((await branch()).barbers).toStrictEqual([]);
  });

  it('Ko Aung has B3 today, Ko Min none; no staff member of the never-list leaks', async () => {
    await setSetting('site.show_barbers', true);
    try {
      const response = await s.raw.get('/api/v1/public/barbers');
      const items = publicBarberListSchema.parse(response.body).items;
      expect(items.map((item) => item.id)).toStrictEqual([
        employees.E001,
        employees.E004,
        employees.E005,
      ]);
      const aung = items.find((item) => item.id === employees.E004);
      expect(aung?.today_branches.map((row) => row.code)).toStrictEqual(['B3']);
      expect(aung?.public_rating).toBe(4.5);
      expect(aung?.book_url).toBe(`/book?branch=B3&barber=${employees.E004}`);
      const min = items.find((item) => item.id === employees.E005);
      expect(min?.today_branches).toStrictEqual([]);
      expect(min?.book_url).toBe(`/book?branch=B3&barber=${employees.E005}`);
      expect(response.text).not.toContain('09 7800 0004');
      expect(Object.keys(aung ?? {})).not.toEqual(
        expect.arrayContaining(['phone', 'email', 'user_id', 'internal_notes']),
      );
    } finally {
      await setSetting('site.show_barbers', false);
    }
  });

  it('Scenario: A split day — B1 then B3, the book link names B1', async () => {
    await setSetting('site.show_barbers', true);
    s.clock?.set(mmt('2026-10-06T10:00:00'));
    try {
      const kyawZin = (await barbers()).find((item) => item.id === employees.E001);
      expect(kyawZin?.today_branches.map((row) => row.code)).toStrictEqual(['B1', 'B3']);
      expect(kyawZin?.book_url).toBe(`/book?branch=B1&barber=${employees.E001}`);
    } finally {
      s.clock?.set(mmt('2026-10-05T10:00:00'));
      await setSetting('site.show_barbers', false);
    }
  });

  it('branch=B3 keeps that branch and adds today_here; the branch page holds them', async () => {
    await setSetting('site.show_barbers', true);
    try {
      const here = await barbers('?branch=B3');
      expect(here.find((item) => item.id === employees.E004)?.today_here).toBe(true);
      expect(here.find((item) => item.id === employees.E005)?.today_here).toBe(false);
      expect(here.some((item) => item.id === employees.E006)).toBe(false);
      expect((await branch()).barbers.map((item) => item.id)).toContain(employees.E005);
      expect((await barbers('?branch=b3')).length).toBe(here.length);
    } finally {
      await setSetting('site.show_barbers', false);
    }
  });

  it('Scenario: The limit — 12 by default, 50 accepted, 51 is 400 validation', async () => {
    await setSetting('site.show_barbers', true);
    try {
      expect((await s.raw.get('/api/v1/public/barbers?limit=50')).status).toBe(200);
      const refused = await s.raw.get('/api/v1/public/barbers?limit=51');
      expect(refused.status).toBe(400);
      expect(refused.body).toMatchObject({ code: 'validation' });
      expect((await barbers('?limit=1')).length).toBe(1);
    } finally {
      await setSetting('site.show_barbers', false);
    }
  });

  it('a barber assigned only to a hidden branch is not public', async () => {
    await setSetting('site.show_barbers', true);
    await s.prisma.branches.update({ where: { id: B2 }, data: { is_public: false } });
    await s.prisma.employees.update({
      where: { id: employees.E007 },
      data: { public_profile: true },
    });
    try {
      expect((await barbers()).some((item) => item.id === employees.E007)).toBe(false);
    } finally {
      await s.prisma.branches.update({ where: { id: B2 }, data: { is_public: true } });
      await s.prisma.employees.update({
        where: { id: employees.E007 },
        data: { public_profile: false },
      });
      await setSetting('site.show_barbers', false);
    }
  });
});
