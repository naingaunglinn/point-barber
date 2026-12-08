import { beforeAll, describe, expect, it, vi } from 'vitest';

import { branch } from '../../test/site-fixtures';

const loaders = vi.hoisted(() => ({ getBranches: vi.fn() }));
vi.mock('../../lib/site/loaders', () => loaders);
vi.mock('next/server', () => ({ connection: async () => undefined }));

beforeAll(() => {
  vi.stubEnv('SITE_ORIGIN', 'https://point.test');
  vi.stubEnv('APP_ORIGIN', 'https://app.point.test');
  vi.stubEnv('NEXT_PUBLIC_API_BASE', '/api/v1');
  vi.stubEnv('API_INTERNAL_BASE', 'http://api:3001/api/v1');
  vi.stubEnv('INTERNAL_SSR_KEY', 's'.repeat(16));
  vi.stubEnv('TURNSTILE_SITE_KEY', '1x00000000000000000000AA');
  vi.stubEnv('INTERNAL_REVALIDATE_KEY', 'r'.repeat(16));
  vi.stubEnv('APP_ENV', 'test');
});

const { default: sitemap } = await import('./sitemap');
const { GET: robots } = await import('./robots.txt/route');

// add-public-website-pages task 7.3 — spec "The sitemap lists the public pages and robots keeps the manage pages out".
describe('the sitemap', () => {
  it('Scenario: A hidden branch is not listed — home, book and B1, B3, both languages, nothing else', async () => {
    loaders.getBranches.mockResolvedValue({ items: [branch('B1'), branch('B3')] });
    const urls = (await sitemap()).map((entry) => entry.url);
    expect(urls).toEqual([
      'https://point.test/my',
      'https://point.test/my/book',
      'https://point.test/my/branches/B1',
      'https://point.test/my/branches/B3',
      'https://point.test/en',
      'https://point.test/en/book',
      'https://point.test/en/branches/B1',
      'https://point.test/en/branches/B3',
    ]);
  });
});

describe('robots', () => {
  it('Scenario: The booking pages stay out — both disallow rules and the sitemap', async () => {
    const response = await robots();
    expect(response.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
    const lines = (await response.text()).split('\n');
    expect(lines).toContain('User-Agent: *');
    expect(lines).toContain('Allow: /');
    expect(lines).toContain('Disallow: /*/booking/');
    expect(lines).toContain('Disallow: /booking/');
    expect(lines).toContain('Sitemap: https://point.test/sitemap.xml');
  });
});
