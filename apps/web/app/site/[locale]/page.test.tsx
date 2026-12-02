// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { renderSite } from '../../../test/render-site';
import { barber, site } from '../../../test/site-fixtures';

const loaders = vi.hoisted(() => ({ getSite: vi.fn(), getBarbers: vi.fn() }));
vi.mock('../../../lib/site/loaders', () => loaders);
vi.mock('next/server', () => ({ connection: async () => undefined }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

const { default: HomePage } = await import('./page');

const home = async (locale: string) =>
  (await HomePage({ params: Promise.resolve({ locale }) })) as ReactElement;

beforeEach(() => {
  loaders.getSite.mockReset();
  loaders.getBarbers.mockReset();
});

// add-public-website-pages tasks 5.2 – 5.5 — the home page (spec "The hero …", "A branch card …", "The home page says
// how booking works", "The services overview …", "The barbers section …"): the sections, in the order of FE-HOME-01.
describe('the home page', () => {
  it('Scenario: The home page — hero, branches, how booking works and services, in that order', async () => {
    loaders.getSite.mockResolvedValue(site());
    renderSite(await home('en'));
    const headings = screen.getAllByRole('heading').map((heading) => heading.textContent);
    expect(headings.slice(0, 2)).toEqual(['Point Barbershop', 'Branches']);
    expect(headings).toEqual(
      expect.arrayContaining([
        'How booking works',
        'Services',
        'Point 1.0',
        'Point 2.0',
        'Point 3.0',
      ]),
    );
    expect(headings.indexOf('How booking works')).toBeGreaterThan(headings.indexOf('Point 3.0'));
    expect(headings.indexOf('Services')).toBeGreaterThan(headings.indexOf('How booking works'));
  });

  it('Scenario: Barbers switched off — the section is not rendered and the API is not asked', async () => {
    loaders.getSite.mockResolvedValue(site());
    renderSite(await home('en'));
    expect(screen.queryByRole('heading', { name: 'Our barbers' })).toBeNull();
    expect(loaders.getBarbers).not.toHaveBeenCalled();
  });

  it('with the switch on the barbers follow the services, at most 12 asked for', async () => {
    loaders.getSite.mockResolvedValue(
      site({ toggles: { show_prices: false, show_barbers: true } }),
    );
    loaders.getBarbers.mockResolvedValue({ items: [barber()] });
    renderSite(await home('en'));
    expect(loaders.getBarbers).toHaveBeenCalledWith({ limit: 12 });
    const headings = screen.getAllByRole('heading').map((heading) => heading.textContent);
    expect(headings.indexOf('Our barbers')).toBeGreaterThan(headings.indexOf('Services'));
    expect(screen.getByRole('link', { name: 'Book with Ko Aung' })).not.toBeNull();
  });

  it('a first segment that is not a language is a 404', async () => {
    await expect(home('fr')).rejects.toThrow('NEXT_NOT_FOUND');
  });
});
