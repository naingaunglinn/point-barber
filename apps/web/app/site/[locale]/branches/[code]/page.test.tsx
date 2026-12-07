// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { renderSite } from '../../../../../test/render-site';
import { branchPage, site } from '../../../../../test/site-fixtures';

const loaders = vi.hoisted(() => ({ getBranch: vi.fn(), getSite: vi.fn() }));
vi.mock('../../../../../lib/site/loaders', () => loaders);
vi.mock('next/server', () => ({ connection: async () => undefined }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

const { default: BranchPage, generateMetadata } = await import('./page');

const open = async (locale: string, code: string) =>
  (await BranchPage({ params: Promise.resolve({ locale, code }) })) as ReactElement;

beforeEach(() => {
  loaders.getBranch.mockReset();
  loaders.getSite.mockReset().mockResolvedValue(site());
});

// add-public-website-pages task 6.1 — the page (spec "The branch page leads with …").
describe('the branch page', () => {
  it('Scenario: B3 — the page of its payload, the loader called with B3 (tag branch:B3)', async () => {
    loaders.getBranch.mockResolvedValue(branchPage());
    renderSite(await open('en', 'B3'));
    expect(loaders.getBranch).toHaveBeenCalledWith('B3');
    expect(screen.getByRole('heading', { level: 1, name: 'Point 3.0' })).not.toBeNull();
  });

  it('upper-cases a lower-case code before the loader runs, so the page is tagged once', async () => {
    loaders.getBranch.mockResolvedValue(branchPage());
    await open('en', 'b3');
    expect(loaders.getBranch).toHaveBeenCalledWith('B3');
  });

  it('Scenario: An unknown branch — B9 is the 404 page', async () => {
    loaders.getBranch.mockImplementation(() => {
      throw new Error('NEXT_NOT_FOUND');
    });
    await expect(open('en', 'B9')).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('a code that cannot be a code never reaches the API', async () => {
    await expect(open('en', 'B3%20x')).rejects.toThrow('NEXT_NOT_FOUND');
    await expect(open('en', 'ABCDEFGHIJK')).rejects.toThrow('NEXT_NOT_FOUND');
    expect(loaders.getBranch).not.toHaveBeenCalled();
  });

  it('a first segment that is not a language is a 404', async () => {
    await expect(open('fr', 'B3')).rejects.toThrow('NEXT_NOT_FOUND');
  });
});

// add-public-website-pages tasks 7.1 / 7.2 on this page — the head and the structured data.
describe('the head and the JSON-LD of the branch page', () => {
  const SHARE = {
    share_image_url: '/api/v1/public/media/0199a3f2-0000-7000-8000-0000000000f1/original',
    share_image_width: 1200,
    share_image_height: 630,
  };
  const withShare = () => {
    const base = site();
    loaders.getSite.mockResolvedValue({ ...base, content: { ...base.content, ...SHARE } });
  };

  it('Scenario: The B3 page in English — title, description, image with size, url, locale, site name, card', async () => {
    withShare();
    loaders.getBranch.mockResolvedValue(branchPage());
    const metadata = await generateMetadata({
      params: Promise.resolve({ locale: 'en', code: 'B3' }),
    });
    expect(metadata.title).toBe('Point Barbershop — Point 3.0');
    expect(metadata.description).toBe('No. 3, Example Road');
    expect(metadata.openGraph).toMatchObject({
      title: 'Point Barbershop — Point 3.0',
      description: 'No. 3, Example Road',
      url: 'https://point.test/en/branches/B3',
      locale: 'en_US',
      siteName: 'Point Barbershop',
      images: [
        {
          url: `https://point.test${SHARE.share_image_url}`,
          width: 1200,
          height: 630,
        },
      ],
    });
    expect(metadata.twitter).toMatchObject({ card: 'summary_large_image' });
    expect(metadata.alternates?.canonical).toBe('https://point.test/en/branches/B3');
    expect(metadata.alternates?.languages).toEqual({
      my: 'https://point.test/my/branches/B3',
      en: 'https://point.test/en/branches/B3',
      'x-default': 'https://point.test/branches/B3',
    });
  });

  it('the Myanmar page says my_MM', async () => {
    loaders.getBranch.mockResolvedValue(branchPage());
    const metadata = await generateMetadata({
      params: Promise.resolve({ locale: 'my', code: 'B3' }),
    });
    expect(metadata.openGraph).toMatchObject({ locale: 'my_MM' });
  });

  it('Scenario: A script tag in an address — exactly one JSON-LD script that parses back to the address', async () => {
    const address = 'No. 3</script><script>alert(1)</script>';
    loaders.getBranch.mockResolvedValue(branchPage({}, { address_en: address }));
    const { container } = renderSite(await open('en', 'B3'));
    const scripts = container.querySelectorAll('script');
    expect(scripts).toHaveLength(1);
    expect(scripts[0]?.getAttribute('type')).toBe('application/ld+json');
    expect(scripts[0]?.innerHTML).not.toContain('</script>');
    const data: unknown = JSON.parse(scripts[0]?.textContent ?? '');
    expect(data).toMatchObject({
      '@type': 'HairSalon',
      address: { streetAddress: address, addressCountry: 'MM' },
    });
  });
});
