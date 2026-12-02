// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { renderSite } from '../../../../test/render-site';
import { branchPage, site } from '../../../../test/site-fixtures';

const loaders = vi.hoisted(() => ({
  getSite: vi.fn(),
  getBarbers: vi.fn(),
  findBranch: vi.fn(),
}));
vi.mock('../../../../lib/site/loaders', () => loaders);
vi.mock('next/server', () => ({ connection: async () => undefined }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

const { default: BookPage, generateMetadata } = await import('./page');

const book = async (locale: string, query: Record<string, string | string[]> = {}) =>
  (await BookPage({
    params: Promise.resolve({ locale }),
    searchParams: Promise.resolve(query),
  })) as ReactElement;

beforeEach(() => {
  loaders.getSite.mockReset().mockResolvedValue(site());
  loaders.getBarbers.mockReset();
  loaders.findBranch.mockReset().mockResolvedValue(null);
});

// add-public-website-pages task 6.5 — the booking entry route (spec "The booking entry route renders the page the
// link names", design D12).
describe('/<locale>/book', () => {
  it('Scenario: A QR link of B3 — /en/book?branch=b3 renders the B3 page, the loader called with B3', async () => {
    loaders.findBranch.mockResolvedValue(branchPage());
    renderSite(await book('en', { branch: 'b3' }));
    expect(loaders.findBranch).toHaveBeenCalledWith('B3');
    expect(screen.getByTestId('site-branch').getAttribute('data-branch')).toBe('B3');
    expect(screen.queryByTestId('site-home')).toBeNull();
  });

  it('Scenario: A hidden branch\'s link — the API answers 404 for B2, so the home page is rendered, not a 404', async () => {
    renderSite(await book('en', { branch: 'B2' }));
    expect(loaders.findBranch).toHaveBeenCalledWith('B2');
    expect(screen.getByTestId('site-home')).not.toBeNull();
  });

  it('an unknown branch (B9) and no branch both give the home page', async () => {
    renderSite(await book('en', { branch: 'B9' }));
    expect(screen.getByTestId('site-home')).not.toBeNull();
    renderSite(await book('en'));
    expect(screen.getAllByTestId('site-home')).toHaveLength(2);
  });

  it('a value that cannot be a branch code is not sent to the API', async () => {
    renderSite(await book('en', { branch: 'b3 or 1=1' }));
    expect(loaders.findBranch).not.toHaveBeenCalled();
    expect(screen.getByTestId('site-home')).not.toBeNull();
  });

  it('takes the first of a repeated branch parameter', async () => {
    await book('en', { branch: ['b1', 'b3'] });
    expect(loaders.findBranch).toHaveBeenCalledWith('B1');
  });

  it('Scenario: Without JavaScript — the message and the phone numbers of B1, B2 and B3', async () => {
    const { container } = renderSite(await book('my'), { locale: 'my' });
    // jsdom runs with scripting off in a <noscript>-aware way only through its markup, so read the markup.
    const noscript = container.querySelector('noscript');
    expect(noscript?.textContent).toContain('အွန်လိုင်း ချိန်းဆိုမှု ယာယီ မရနိုင်ပါ။ ဆိုင်ခွဲကို ဖုန်းခေါ်ပေးပါ။');
    for (const phone of ['09 7700 0001', '09 7700 0002', '09 7700 0003']) {
      expect(noscript?.textContent).toContain(phone);
    }
    expect(noscript?.querySelectorAll('a[href^="tel:"]')).toHaveLength(3);
  });

  it('a first segment that is not a language is a 404', async () => {
    await expect(book('fr')).rejects.toThrow('NEXT_NOT_FOUND');
  });
});

describe('the head of /<locale>/book', () => {
  const head = async (locale: string) =>
    generateMetadata({ params: Promise.resolve({ locale }) });

  it('Scenario: the title "Book a haircut — Point Barbershop" and the canonical without the query', async () => {
    const metadata = await head('en');
    expect(metadata.title).toBe('Book a haircut — Point Barbershop');
    expect(metadata.alternates?.canonical).toBe('https://point.test/en/book');
    expect(metadata.openGraph?.url).toBe('https://point.test/en/book');
  });

  it('the Myanmar title names the company in Myanmar', async () => {
    const metadata = await head('my');
    expect(metadata.title).toBe('ဆံပင်ညှပ်ရန် ချိန်းဆိုပါ — ပွိုင့် ဘာဘာရှော့');
    expect(metadata.alternates?.canonical).toBe('https://point.test/my/book');
  });

  it('lists the two languages and x-default for the entry page', async () => {
    const metadata = await head('en');
    expect(metadata.alternates?.languages).toEqual({
      my: 'https://point.test/my/book',
      en: 'https://point.test/en/book',
      'x-default': 'https://point.test/book',
    });
  });
});
