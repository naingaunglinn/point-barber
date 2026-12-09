import { randomUUID } from 'node:crypto';

import { COMPANY_ROOM } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { BackgroundTasks } from '../src/common/http/background-tasks.js';
import { InMemoryRealtimePublisher, RealtimePublisher } from '../src/modules/platform/index.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';

// add-website-management tasks 6.2, 6.4 and 6.5 — P8.WEB.02 (P8-RULE-11 · P8-RULE-19 · owner WM2 ★ ·
// design D4 / D12 / D13): the site content is saved in one transaction with its history, texts are
// bounded and refuse Zawgyi, the announcement's dates are checked when it changes, a save queues the tags
// of what changed, a stale save is refused, and the cover and share image are single-image fields.
// The scenarios run in order on one database. Monday 05/Oct/2026 at 10:00 AM MMT; an upload is ten minutes old when it is saved.
const { users } = FIXTURE_IDS;
const mmt = (local: string) => new Date(`${local}+06:30`);
const TEN_AM = '2026-10-05T10:00:00.000+06:30';
const PATH = '/api/v1/website/content';
// Zawgyi (the company test's sample): the address of a company, typed in Zawgyi.
const ZAWGYI = 'အမွတ္ ၁၂၊ စမ္းသပ္လမ္း၊ ရန္ကုန္';
const HERO_MM = 'ပွိုင့် ဘာဘာရှော့ မှ ကြိုဆိုပါတယ်';
const ANNOUNCEMENT = {
  text_mm: 'ဒီနေ့ ညနေ ၆ နာရီ ပိတ်ပါမယ်',
  text_en: 'Closing at 6:00 PM today',
  start_date: '2026-10-05',
  end_date: '2026-10-05',
};

/** The form of the defaults — every member of `SiteContentWrite`. */
const DEFAULTS = {
  hero_title: { mm: '', en: null },
  hero_subtitle: { mm: '', en: null },
  cover_attachment_id: null,
  share_image_attachment_id: null,
  seo_title: null,
  seo_description: null,
  announcement: null,
  show_prices: false,
  show_barbers: false,
};

let s: SeededApp;
let companyId: string;
const cookies = new Map<FixturePerson, string>();

beforeAll(async () => {
  s = await seededApp(mmt('2026-10-05T10:00:00'), { poolSize: 6 });
  companyId = (await s.prisma.companies.findFirstOrThrow({ select: { id: true } })).id;
}, 90_000);
afterAll(() => s.close());

const at = (local: string) => s.clock?.set(mmt(local));
const cookieOf = async (who: FixturePerson) => {
  const cookie = cookies.get(who) ?? (await s.signIn(who)).cookie;
  cookies.set(who, cookie);
  return cookie;
};
const save = async (who: FixturePerson, body: object) => {
  const res = await s.http
    .put(PATH)
    .set('Cookie', await cookieOf(who))
    .send(body);
  await s.app.get(BackgroundTasks).drain();
  return res;
};
/** The last form the admin read, with the members of `over` changed. */
let form: typeof DEFAULTS & Record<string, unknown> = { ...DEFAULTS };
const saveForm = async (over: object, who: FixturePerson = 'E001') => {
  const res = await save(who, { ...form, ...over });
  if (res.status === 200) form = { ...form, ...over };
  return res;
};
const rows = () =>
  s.prisma.settings.findMany({
    where: { key: { startsWith: 'site.' } },
    orderBy: { key: 'asc' },
    select: { key: true, value: true, updated_at: true },
  });
const valueOf = async (key: string) => (await rows()).find((row) => row.key === key)?.value;
const history = () => s.prisma.settings_history.count();
const jobs = () =>
  s.prisma.$queryRaw<{ data: { tags: string[] } }[]>`
    SELECT data FROM pgboss.job WHERE name = 'site.revalidate' ORDER BY created_on`;
const audits = () =>
  s.prisma.audit_events.findMany({
    where: { action: 'website.content_update' },
    orderBy: { occurred_at: 'asc' },
    select: { branch_id: true, before_data: true, after_data: true },
  });
const written = async () => ({
  rows: (await rows()).length,
  history: await history(),
  jobs: (await jobs()).length,
  audits: (await audits()).length,
});
const changedKeys = () => {
  const bound = s.app.get(RealtimePublisher);
  if (!(bound instanceof InMemoryRealtimePublisher)) throw new Error('expected the in-memory fake');
  return bound.messages
    .filter((message) => message.envelope.event === 'settings.changed')
    .map((message) => ({ rooms: message.rooms, data: message.envelope.data }));
};
const staging = async (
  userId: string,
  mime = 'image/jpeg',
  size: [number, number] = [1920, 1080],
) => {
  const id = randomUUID();
  await s.prisma.attachments.create({
    data: {
      id,
      company_id: companyId,
      entity_type: 'uploads',
      entity_id: userId,
      kind: 2,
      storage_key: `att/2026/10/${id}/original.jpg`,
      file_name: 'cover-a.jpg',
      mime_type: mime,
      size_bytes: 200_000n,
      image_width: size[0],
      image_height: size[1],
      uploaded_by_user_id: userId,
      uploaded_at: new Date((s.clock?.now() ?? mmt('2026-10-05T10:00:00')).getTime() - 10 * 60_000),
    },
  });
  return id;
};
const attachment = (id: string) => s.prisma.attachments.findUniqueOrThrow({ where: { id } });

describe('add-website-management · website · Site content is written in one transaction with its history (task 6.2)', () => {
  it('Scenario: A branch manager is refused — 403 company_scope_required, nothing written', async () => {
    const before = await written();
    const res = await save('E002', { ...DEFAULTS, show_prices: true });
    expect([res.status, res.body.code]).toStrictEqual([403, 'company_scope_required']);
    expect(await written()).toStrictEqual(before);
  });

  it('Scenario: The first save — two rows, two history rows, two settings.changed, live_within_seconds 10', async () => {
    const res = await saveForm({
      hero_title: { mm: HERO_MM, en: 'Welcome to Point' },
      show_prices: true,
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      hero_title: { mm: HERO_MM, en: 'Welcome to Point' },
      show_prices: true,
      live_within_seconds: 10,
      updated_at: TEN_AM,
      updated_by: { user_id: users.E001 },
    });
    expect((await rows()).map((row) => row.key)).toStrictEqual([
      'site.hero_title',
      'site.show_prices',
    ]);
    expect(await history()).toBe(2);
    expect(changedKeys()).toStrictEqual([
      { rooms: [COMPANY_ROOM], data: { key: 'site.hero_title' } },
      { rooms: [COMPANY_ROOM], data: { key: 'site.show_prices' } },
    ]);
    // Prices switched on: the site, the home page and every ACTIVE branch (one job).
    expect((await jobs()).map((job) => job.data.tags)).toStrictEqual([
      ['site', 'home', 'branch:B1', 'branch:B2', 'branch:B3'],
    ]);
  });

  it('Scenario: Nothing changed — the same body at 10:05 writes no row, history, audit row or job', async () => {
    const before = await written();
    at('2026-10-05T10:05:00');
    const res = await saveForm({});
    expect(res.status).toBe(200);
    expect(res.body.updated_at).toBe(TEN_AM);
    expect(await written()).toStrictEqual(before);
  });

  it('Scenario: SEO title at the limit and one past it', async () => {
    at('2026-10-05T10:10:00');
    expect((await saveForm({ seo_title: { mm: '', en: 'x'.repeat(70) } })).status).toBe(200);
    const before = await written();
    const res = await save('E001', { ...form, seo_title: { mm: '', en: 'x'.repeat(71) } });
    expect([res.status, res.body.code]).toStrictEqual([400, 'validation']);
    expect(res.body.errors[0]).toStrictEqual({
      field: 'seo_title.en',
      code: 'too_big',
      params: { maximum: 70 },
    });
    expect(await written()).toStrictEqual(before);
  });

  it.each([
    ['hero_title.mm', { hero_title: { mm: 'က'.repeat(81), en: null } }, 80],
    ['hero_subtitle.en', { hero_subtitle: { mm: '', en: 'x'.repeat(161) } }, 160],
    ['seo_description.mm', { seo_description: { mm: 'က'.repeat(161), en: null } }, 160],
  ])(
    'lengths: %s one past its bound is 400 validation and nothing is written',
    async (field, over, maximum) => {
      const before = await written();
      const res = await save('E001', { ...form, ...over });
      expect([res.status, res.body.code, res.body.errors[0]]).toStrictEqual([
        400,
        'validation',
        { field, code: 'too_big', params: { maximum } },
      ]);
      expect(await written()).toStrictEqual(before);
    },
  );

  it('Scenario: An empty Myanmar hero title is allowed', async () => {
    at('2026-10-05T10:15:00');
    const res = await saveForm({ hero_title: { mm: '', en: null } });
    expect(res.status).toBe(200);
    expect(res.body.hero_title).toStrictEqual({ mm: '', en: null });
  });

  it('Scenario: An SEO description in English only — 200, no minimum (Part 8 §17)', async () => {
    const res = await saveForm({ seo_description: { mm: '', en: 'Haircuts in Yangon' } });
    expect(res.status).toBe(200);
    expect(res.body.seo_description).toStrictEqual({ mm: '', en: 'Haircuts in Yangon' });
  });

  it('Scenario: Zawgyi text — 400 zawgyi_text at hero_subtitle.mm and nothing is stored', async () => {
    const before = await written();
    const res = await save('E001', { ...form, hero_subtitle: { mm: ZAWGYI, en: null } });
    expect([res.status, res.body.code]).toStrictEqual([400, 'zawgyi_text']);
    expect(res.body.errors[0]).toStrictEqual({ field: 'hero_subtitle.mm', code: 'zawgyi_text' });
    expect(await written()).toStrictEqual(before);
  });
});

describe('add-website-management · website · The announcement has dates checked when it changes (task 6.2 · WM2 ★)', () => {
  it('Scenario: An announcement that ends today is accepted', async () => {
    at('2026-10-05T10:20:00');
    const res = await saveForm({ announcement: ANNOUNCEMENT });
    expect(res.status).toBe(200);
    expect(res.body.announcement).toStrictEqual(ANNOUNCEMENT);
  });

  it('Scenario: An end date before today — 400 validation at announcement.end_date, nothing stored', async () => {
    const before = await written();
    const res = await save('E001', {
      ...form,
      announcement: { ...ANNOUNCEMENT, start_date: '2026-10-01', end_date: '2026-10-04' },
    });
    expect([res.status, res.body.code]).toStrictEqual([400, 'validation']);
    expect(res.body.errors[0]).toStrictEqual({
      field: 'announcement.end_date',
      code: 'too_small',
      params: { minimum: '2026-10-05' },
    });
    expect(await written()).toStrictEqual(before);
  });

  it('an end date before the start date is end_before_start at announcement.end_date', async () => {
    const res = await save('E001', {
      ...form,
      announcement: { ...ANNOUNCEMENT, start_date: '2026-10-07', end_date: '2026-10-06' },
    });
    expect([res.status, res.body.errors[0]?.field, res.body.errors[0]?.code]).toStrictEqual([
      400,
      'announcement.end_date',
      'end_before_start',
    ]);
  });

  it('Scenario: An ended announcement does not block another save — the stored one, sent unchanged, passes', async () => {
    // The stored announcement ended on 05/Oct; on 06/Oct the form sends it back with show_barbers on.
    at('2026-10-06T09:00:00');
    const res = await saveForm({ show_barbers: true });
    expect(res.status).toBe(200);
    expect(await valueOf('site.show_barbers')).toBe(true);
    expect(res.body.announcement).toStrictEqual(ANNOUNCEMENT);
  });
});

describe('add-website-management · website · A content save queues the revalidation tags of what changed (task 6.4)', () => {
  it('Scenario: Barbers switched on — site, home and barbers only', async () => {
    at('2026-10-06T09:10:00');
    await saveForm({ show_barbers: false });
    const res = await saveForm({ show_barbers: true });
    expect(res.status).toBe(200);
    expect((await jobs()).at(-1)?.data.tags).toStrictEqual(['site', 'home', 'barbers']);
  });

  it('Scenario: Prices switched on — exactly one job with the site, home and every ACTIVE branch', async () => {
    at('2026-10-06T09:15:00');
    await saveForm({ show_prices: false });
    const count = (await jobs()).length;
    const res = await saveForm({ show_prices: true });
    expect(res.status).toBe(200);
    expect(await jobs()).toHaveLength(count + 1);
    expect((await jobs()).at(-1)?.data.tags).toStrictEqual([
      'site',
      'home',
      'branch:B1',
      'branch:B2',
      'branch:B3',
    ]);
  });

  it('a text only queues the site and the home page', async () => {
    at('2026-10-06T09:20:00');
    const res = await saveForm({ hero_subtitle: { mm: 'ဆံပင်ညှပ်ဆိုင်', en: 'Barbershop' } });
    expect(res.status).toBe(200);
    expect((await jobs()).at(-1)?.data.tags).toStrictEqual(['site', 'home']);
  });

  it('Scenario: Content audit — one row with the changed keys only, branch_id NULL', async () => {
    at('2026-10-06T09:25:00');
    await saveForm({ show_prices: false });
    const count = (await audits()).length;
    await saveForm({ show_prices: true });
    const all = await audits();
    expect(all).toHaveLength(count + 1);
    expect(all.at(-1)).toStrictEqual({
      branch_id: null,
      before_data: { 'site.show_prices': false },
      after_data: { 'site.show_prices': true },
    });
  });

  it('Scenario: Two admins on one form — a stale expected_updated_at is 409 conflict and nothing changes', async () => {
    const before = await written();
    const newest = (await save('E001', { ...form, expected_updated_at: null })).body.updated_at;
    expect(newest).toBe('2026-10-06T09:25:00.000+06:30');
    const res = await save('E001', {
      ...form,
      show_prices: false,
      expected_updated_at: '2026-10-05T09:58:00.000+06:30',
    });
    expect([res.status, res.body.code]).toStrictEqual([409, 'conflict']);
    expect(await valueOf('site.show_prices')).toBe(true);
    expect(await written()).toStrictEqual(before);
    // The newest value (or none at all) is not stale.
    const fresh = await save('E001', { ...form, show_prices: false, expected_updated_at: newest });
    expect(fresh.status).toBe(200);
  });
});

describe('add-website-management · website · The cover and the share image are single-image fields (task 6.5)', () => {
  let cover1: string;
  let cover2: string;
  let share: string;

  it('Scenario: A new cover — linked to the site (the company id), cover_image carries its public path', async () => {
    at('2026-10-06T10:00:00');
    cover1 = await staging(users.E001);
    const res = await saveForm({ cover_attachment_id: cover1 });
    expect(res.status).toBe(200);
    expect(res.body.cover_image).toStrictEqual({
      attachment_id: cover1,
      url: `/api/v1/public/media/${cover1}/original`,
    });
    expect(await attachment(cover1)).toMatchObject({ entity_type: 'site', entity_id: companyId });
  });

  it('Scenario: The cover is replaced — the old file is soft-deleted by the system', async () => {
    at('2026-10-06T10:05:00');
    cover2 = await staging(users.E001);
    const res = await saveForm({ cover_attachment_id: cover2 });
    expect(res.status).toBe(200);
    expect(res.body.cover_image.attachment_id).toBe(cover2);
    expect(await attachment(cover1)).toMatchObject({
      deleted_at: mmt('2026-10-06T10:05:00'),
      deleted_by_user_id: null,
    });
    expect(await attachment(cover2)).toMatchObject({ deleted_at: null, entity_type: 'site' });
  });

  it('Scenario: The share image while a cover exists — 200 and the cover stays live', async () => {
    at('2026-10-06T10:10:00');
    share = await staging(users.E001, 'image/jpeg', [1200, 630]);
    const res = await saveForm({ share_image_attachment_id: share });
    expect(res.status).toBe(200);
    expect(res.body.share_image.attachment_id).toBe(share);
    expect(res.body.cover_image.attachment_id).toBe(cover2);
    expect((await attachment(cover2)).deleted_at).toBeNull();
    expect(await attachment(share)).toMatchObject({ deleted_at: null, entity_id: companyId });
  });

  it("Scenario: Somebody else's upload — Ma Hnin's staging row is 422 attachment_invalid not_yours, nothing changes", async () => {
    at('2026-10-06T10:15:00');
    const hnins = await staging(users.E002);
    const before = await written();
    const res = await save('E001', { ...form, share_image_attachment_id: hnins });
    expect([res.status, res.body.code, res.body.context]).toStrictEqual([
      422,
      'attachment_invalid',
      { attachment_id: hnins, reason: 'not_yours' },
    ]);
    expect(await valueOf('site.share_image_attachment_id')).toBe(share);
    expect(await written()).toStrictEqual(before);
    expect((await attachment(hnins)).entity_type).toBe('uploads');
  });

  it('removing the cover (null) soft-deletes it and clears the setting', async () => {
    at('2026-10-06T10:20:00');
    const res = await saveForm({ cover_attachment_id: null });
    expect(res.status).toBe(200);
    expect(res.body.cover_image).toBeNull();
    expect((await attachment(cover2)).deleted_at).toStrictEqual(mmt('2026-10-06T10:20:00'));
    expect((await attachment(share)).deleted_at).toBeNull();
  });

  // The public media route is #17 PR 5 (#431), not on main yet: the DB state above is asserted, the public
  // answers wait for it.
  it.todo(
    'Scenario: A new cover — GET /api/v1/public/media/<C1>/w800 without a session answers 200 (#431)',
  );
  it.todo(
    'Scenario: The cover is replaced — GET /api/v1/public/media/<C1>/w800 without a session answers 404 (#431)',
  );
  // POST /v1/attachments/:id/remove is #17 PR r1 (#382), not on main yet.
  it.todo(
    'Scenario: The current cover cannot be removed — POST /v1/attachments/<C2>/remove is 409 attachment_in_use with context.field site.cover_attachment_id (#382)',
  );
});
