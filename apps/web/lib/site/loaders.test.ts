import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { ID, barber, branch, site } from '../../test/site-fixtures';

const cache = vi.hoisted(() => ({ tags: [] as string[][], life: [] as string[] }));
vi.mock('next/cache', () => ({
  cacheTag: (...tags: string[]) => cache.tags.push(tags),
  cacheLife: (profile: string) => cache.life.push(profile),
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

const { findBranch, getBarbers, getBranch, getBranches, getSite, getSystemStatus } =
  await import('./loaders');

const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();

beforeAll(() => {
  vi.stubEnv('SITE_ORIGIN', 'https://point.test');
  vi.stubEnv('APP_ORIGIN', 'https://app.point.test');
  vi.stubEnv('NEXT_PUBLIC_API_BASE', '/api/v1');
  vi.stubEnv('API_INTERNAL_BASE', 'http://api:3001/api/v1');
  vi.stubEnv('INTERNAL_SSR_KEY', 's'.repeat(16));
  vi.stubEnv('TURNSTILE_SITE_KEY', '1x00000000000000000000AA');
  vi.stubEnv('INTERNAL_REVALIDATE_KEY', 'r'.repeat(16));
  vi.stubEnv('APP_ENV', 'test');
  vi.stubGlobal('fetch', fetchMock);
});

beforeEach(() => {
  cache.tags = [];
  cache.life = [];
  fetchMock.mockReset();
});

const answer = (body: unknown, status = 200) =>
  fetchMock.mockResolvedValue(Response.json(body, { status }));

// add-public-website-pages task 4.2 — spec "Pages are server-rendered from a tagged cache with a 5-minute
// fallback" (ADR-006 · proposal reading 3).
describe('the site loaders', () => {
  it('P8.PUB.01 — the SSR key, the internal base, the tags site, home and services, the site profile', async () => {
    answer(site());
    const payload = await getSite();
    expect(payload.company.name_en).toBe('Point Barbershop');
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('http://api:3001/api/v1/public/site');
    expect(init?.headers).toEqual({ 'X-Internal-Key': 's'.repeat(16) });
    expect(cache.tags).toEqual([['site', 'home', 'services']]);
    expect(cache.life).toEqual(['site']);
  });

  it('P8.PUB.02 — tag home', async () => {
    answer({ items: [branch('B1')], server_time: site().server_time });
    expect((await getBranches()).items).toHaveLength(1);
    expect(cache.tags).toEqual([['home']]);
  });

  it('P8.PUB.03 — tags branch:<CODE>, services and barbers', async () => {
    answer({
      ...branch('B3'),
      email: null,
      social_links: {},
      services: [],
      home_service: { available: false },
      prices_shown: false,
      barbers: [],
      server_time: site().server_time,
    });
    expect((await getBranch('B3')).code).toBe('B3');
    expect(cache.tags).toEqual([['branch:B3', 'services', 'barbers']]);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://api:3001/api/v1/public/branches/B3');
  });

  it('a 404 of the branch page becomes the site 404', async () => {
    answer({ code: 'not_found' }, 404);
    await expect(getBranch('B9')).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('P8.PUB.04 — tag barbers, the limit and the branch in the query', async () => {
    answer({ items: [barber()] });
    expect((await getBarbers({ branch: 'B3', limit: 6 })).items[0]?.id).toBe(ID.koAung);
    expect(cache.tags).toEqual([['barbers']]);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'http://api:3001/api/v1/public/barbers?limit=6&branch=B3',
    );
  });

  it('the default limit is 12', async () => {
    answer({ items: [] });
    await getBarbers();
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://api:3001/api/v1/public/barbers?limit=12');
  });

  it('a failing API throws, so the error page shows and nothing wrong is cached', async () => {
    answer({ code: 'internal_error' }, 500);
    await expect(getSite()).rejects.toThrow('answered 500');
  });

  it('an answer that is not the public shape throws', async () => {
    answer({ company: {} });
    await expect(getSite()).rejects.toThrow();
  });
});

// add-public-website-pages tasks 6.5 / 7.5 — the two reads of the entry route and the status page.
describe('findBranch and getSystemStatus', () => {
  it('findBranch is null for a branch the site cannot show, with the same tags — the /book route never answers 404', async () => {
    answer({ code: 'not_found' }, 404);
    expect(await findBranch('B2')).toBeNull();
    expect(cache.tags).toEqual([['branch:B2', 'services', 'barbers']]);
  });

  it('getSystemStatus reads the internal base on every request: no cache tag, no cache', async () => {
    answer({
      maintenance: true,
      until: '2026-10-05T14:00:00+06:30',
      message_mm: null,
      message_en: 'Backup restore',
      version: '1.0.0',
      server_time: '2026-10-05T10:00:00+06:30',
    });
    expect((await getSystemStatus()).message_en).toBe('Backup restore');
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://api:3001/api/v1/system/status');
    expect(fetchMock.mock.calls[0]?.[1]).toEqual({ cache: 'no-store' });
    expect(cache.tags).toEqual([]);
  });

  it('a failing status answer throws', async () => {
    answer({ code: 'internal_error' }, 500);
    await expect(getSystemStatus()).rejects.toThrow('answered 500');
  });
});
