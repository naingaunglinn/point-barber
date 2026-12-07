// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderSite } from '../../test/render-site';
import { ID, barber, branchPage, week } from '../../test/site-fixtures';
import { BranchHeader } from './BranchHeader';
import { BranchView } from './BranchView';
import { OpeningHoursTable } from './OpeningHoursTable';

// add-public-website-pages tasks 6.1 – 6.4 — the pieces of the branch page: the head (spec "The branch page leads with
// …"), the hours table ("The hours table …"), the services ("Branch services show categories …") and the barbers
// ("The branch page shows the barbers of this branch"). Monday 05/Oct/2026, 10:00 AM in Yangon unless said otherwise.
const view = (page = branchPage(), locale: 'en' | 'my' = 'en') =>
  renderSite(<BranchView locale={locale} branch={page} />, { locale });

describe('the head of the branch page (6.1)', () => {
  it('Scenario: the name, the full address and the three buttons', () => {
    renderSite(<BranchHeader locale="en" branch={branchPage()} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Point 3.0' })).not.toBeNull();
    expect(screen.getByText('No. 3, Example Road')).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Call' }).getAttribute('href')).toBe(
      'tel:+95977000003',
    );
    expect(screen.getByRole('link', { name: 'Directions' }).getAttribute('href')).toBe(
      'https://www.google.com/maps/search/?api=1&query=16.8409,96.1735',
    );
    expect(screen.getByRole('link', { name: 'Book at this branch' }).getAttribute('href')).toBe(
      '/en/book?branch=B3',
    );
  });

  it("Directions prefers the admin's map link, and is left out without a link or coordinates", () => {
    const { rerender } = renderSite(
      <BranchHeader locale="en" branch={branchPage({}, { map_url: 'https://maps.example/b3' })} />,
    );
    expect(screen.getByRole('link', { name: 'Directions' }).getAttribute('href')).toBe(
      'https://maps.example/b3',
    );
    rerender(
      <BranchHeader
        locale="en"
        branch={branchPage({}, { latitude: null, longitude: null, map_url: null })}
      />,
    );
    expect(screen.queryByRole('link', { name: 'Directions' })).toBeNull();
  });

  it('shows the status line and the closure notice of the branch', () => {
    renderSite(<BranchHeader locale="en" branch={branchPage()} />);
    expect(screen.getByText('Open now · closes 9:00 PM')).not.toBeNull();
    expect(
      screen.getByText('Point 3.0 is closed 12/Oct/2026 – 13/Oct/2026 · Closed (test)'),
    ).not.toBeNull();
  });

  it('owner 07/Dec: the hours are text in the head, from the weekday names and the 12-hour times of the table', () => {
    const { container } = renderSite(<BranchHeader locale="en" branch={branchPage()} />);
    const list = container.querySelector('[data-slot="hours-summary"]');
    expect(list?.textContent).toBe('Monday – Sunday 9:00 AM – 9:00 PM');
  });

  it('groups days with the same hours and writes a closed day with the table word', () => {
    const page = branchPage(
      {},
      {
        hours: week({
          6: { closes_at: '18:00' },
          7: { is_closed: true, opens_at: null, closes_at: null },
        }),
      },
    );
    const { container } = renderSite(<BranchHeader locale="en" branch={page} />);
    const rows = [...container.querySelectorAll('[data-slot="hours-summary"] li')].map(
      (row) => row.textContent,
    );
    expect(rows).toEqual([
      'Monday – Friday 9:00 AM – 9:00 PM',
      'Saturday 9:00 AM – 6:00 PM',
      'Sunday Closed',
    ]);
  });

  it('draws no hours text for a branch without hours', () => {
    const { container } = renderSite(
      <BranchHeader locale="en" branch={branchPage({}, { hours: [] })} />,
    );
    expect(container.querySelector('[data-slot="hours-summary"]')).toBeNull();
  });

  it('Scenario: the sticky bar — a phone keeps Book at this branch at the bottom, no map is loaded', () => {
    const { container } = view();
    const bar = container.querySelector('[data-slot="sticky-book-bar"]');
    expect(bar).not.toBeNull();
    expect(bar?.className).toContain('fixed');
    expect(bar?.className).toContain('bottom-0');
    expect(bar?.className).toContain('md:hidden');
    expect(
      within(bar as HTMLElement).getByRole('link', { name: 'Book at this branch' }),
    ).not.toBeNull();
    expect(container.querySelector('iframe, [data-slot="map"], script')).toBeNull();
  });

  it('the Myanmar page', () => {
    renderSite(<BranchHeader locale="my" branch={branchPage()} />, { locale: 'my' });
    expect(screen.getByRole('heading', { level: 1, name: 'ပွိုင့် 3.0' })).not.toBeNull();
    expect(screen.getByRole('link', { name: 'ဒီဆိုင်ခွဲမှာ ချိန်းမည်' })).not.toBeNull();
  });
});

describe('OpeningHoursTable (6.2)', () => {
  it('Scenario: seven rows, Monday first, 12-hour times, today highlighted', () => {
    renderSite(<OpeningHoursTable hours={week()} locale="en" />);
    const rows = screen.getAllByRole('row');
    expect(rows).toHaveLength(7);
    expect(rows[0]?.textContent).toBe('Monday9:00 AM – 9:00 PM');
    expect(rows[6]?.textContent).toBe('Sunday9:00 AM – 9:00 PM');
    expect(rows[0]?.getAttribute('data-today')).toBe('true');
    expect(rows[0]?.getAttribute('aria-current')).toBe('date');
    expect(rows.filter((row) => row.getAttribute('data-today') === 'true')).toHaveLength(1);
  });

  it('Scenario: Monday closed — the highlighted first row reads "Monday · Closed"', () => {
    renderSite(
      <OpeningHoursTable
        hours={week({ 1: { is_closed: true, opens_at: null, closes_at: null } })}
        locale="en"
      />,
    );
    const first = screen.getAllByRole('row')[0];
    expect(first?.getAttribute('data-today')).toBe('true');
    expect(first?.textContent).toBe('MondayClosed');
  });

  it('the day comes from Yangon, not the device: Sunday 04/Oct 20:00 UTC is Monday morning there', () => {
    renderSite(<OpeningHoursTable hours={week()} locale="en" />, { now: '2026-10-04T20:00:00Z' });
    expect(screen.getAllByRole('row')[0]?.getAttribute('data-today')).toBe('true');
  });

  it('marks no row before the browser knows the time (the server HTML)', () => {
    renderSite(<OpeningHoursTable hours={week()} locale="en" />, { now: null });
    expect(screen.getAllByRole('row').filter((row) => row.hasAttribute('data-today'))).toHaveLength(
      0,
    );
  });

  it('a day without a row is closed', () => {
    renderSite(<OpeningHoursTable hours={week().slice(0, 6)} locale="en" />);
    expect(screen.getAllByRole('row')[6]?.textContent).toBe('SundayClosed');
  });

  it('Scenario: a branch without hours shows "Hours not set" and no table', () => {
    renderSite(<OpeningHoursTable hours={[]} locale="en" />);
    expect(screen.getByText('Hours not set')).not.toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('the Myanmar weekday names and the closed word', () => {
    renderSite(
      <OpeningHoursTable
        hours={week({ 1: { is_closed: true, opens_at: null, closes_at: null } })}
        locale="my"
      />,
      { locale: 'my' },
    );
    expect(screen.getAllByRole('row')[0]?.textContent).toBe('တနင်္လာနေ့ပိတ်');
  });
});

describe('the services (6.3)', () => {
  it('Scenario: Prices hidden — no Ks amount, names, durations and a Book link each', () => {
    const { container } = view();
    expect(container.textContent).not.toContain('Ks');
    expect(screen.getByRole('heading', { name: 'Services', level: 3 })).not.toBeNull();
    expect(screen.getByRole('heading', { name: 'Haircut' })).not.toBeNull();
    expect(screen.getByText('30 min')).not.toBeNull();
    expect(screen.queryByText('Prices vary by barber')).toBeNull();
    expect(screen.queryByText(/Options and prices/)).toBeNull();
  });

  it("Scenario: A service row's link — /en/book?branch=B3&svc=<Haircut id>", () => {
    view();
    const link = screen.getByRole('link', { name: 'Book Haircut' });
    expect(link.getAttribute('href')).toBe(`/en/book?branch=B3&svc=${ID.haircut}`);
    expect(link.textContent).toBe('Book');
    expect(
      screen.getAllByRole('link', { name: /^Book (Haircut|Shave|Hair wash|Hair colour)$/ }),
    ).toHaveLength(4);
  });

  it('Scenario: Prices shown in English — 8,000 Ks, Prices vary by barber', () => {
    view(branchPage({ prices: true }));
    expect(screen.getByText('30 min · 8,000 Ks')).not.toBeNull();
    expect(screen.getByText('Prices vary by barber')).not.toBeNull();
    expect(screen.getByText('20 min · 3,000 Ks')).not.toBeNull();
  });

  it('Scenario: Prices shown in Myanmar — the same 8,000 Ks, no ကျပ်', () => {
    const { container } = view(branchPage({ prices: true }), 'my');
    expect(screen.getByText('30 မိနစ် · 8,000 Ks')).not.toBeNull();
    expect(container.textContent).not.toContain('ကျပ်');
  });

  it('Scenario: the option grid lists the five sold cells, no Brown · Long, a price and a time each', () => {
    const { container } = view(branchPage({ prices: true }), 'en');
    const grid = container.querySelector('[data-slot="price-grid"]') as HTMLElement;
    expect(within(grid).getByText('Options and prices')).not.toBeNull();
    const rows = within(grid).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(5);
    const texts = rows.map((row) => row.textContent);
    expect(texts).toContain('BlackShort25,000 Ks1 h 30 min');
    expect(texts.some((text) => text?.startsWith('BrownLong'))).toBe(false);
    expect(
      within(grid)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Colour', 'Length', 'Price', 'Time']);
  });

  it('the Myanmar grid keeps 25,000 Ks for Black · Short', () => {
    const { container } = view(branchPage({ prices: true }), 'my');
    expect(container.querySelector('[data-slot="price-grid"]')?.textContent).toContain(
      'အနက်တို25,000 Ks1 နာရီ 30 မိနစ်',
    );
  });

  it('shows no grid and no amount with prices hidden even when the payload carries them', () => {
    const page = branchPage({ prices: true }, { prices_shown: false });
    const { container } = view(page);
    expect(container.textContent).not.toContain('Ks');
    expect(container.querySelector('[data-slot="price-grid"]')).toBeNull();
  });

  it('Scenario: home service with prices off — the note, no amount', () => {
    const { container } = view(branchPage({ home: true }));
    expect(
      screen.getByText('Home service available · home prices + transport fee apply'),
    ).not.toBeNull();
    expect(container.textContent).not.toContain('Ks');
  });

  it('Scenario: home service with prices on — the home price and the transport fee', () => {
    view(branchPage({ prices: true, home: true }));
    expect(screen.getByText('Transport fee 6,000 Ks')).not.toBeNull();
    expect(screen.getByText('Home price 12,000 Ks')).not.toBeNull();
  });

  it('no home note when the branch offers no home service', () => {
    const { container } = view();
    expect(container.querySelector('[data-slot="home-service"]')).toBeNull();
  });

  it('a branch with no website service has no services section', () => {
    const { container } = view(branchPage({}, { services: [] }));
    expect(container.querySelector('[data-slot="branch-services"]')).toBeNull();
  });

  it('a long description is clamped to two lines with More', () => {
    const long = 'x'.repeat(120);
    const page = branchPage();
    const first = page.services[0]?.items[0];
    if (first === undefined) throw new Error('fixture');
    first.public_description_en = long;
    view(page);
    const card = screen.getByRole('heading', { name: 'Haircut' }).closest('li') as HTMLElement;
    expect(within(card).getByText(long).className).toContain('line-clamp-2');
    expect(within(card).getByRole('button', { name: 'More' })).not.toBeNull();
  });
});

describe('the barbers of this branch (6.4)', () => {
  it('Scenario: Barbers off — the API sends none and the section is not drawn', () => {
    const { container } = view();
    expect(container.querySelector('[data-slot="barbers-section"]')).toBeNull();
  });

  it('Scenario: Not here today — Ko Min reads "Not here today"; Ko Aung "Today here" and books this branch', () => {
    const koMin = barber({
      id: ID.koMin,
      name_mm: 'ကိုမင်း',
      name_en: 'Ko Min',
      today_branches: [],
      today_here: false,
    });
    view(branchPage({}, { barbers: [barber({ today_here: true }), koMin] }));
    expect(screen.getByRole('heading', { name: 'Barbers at this branch' })).not.toBeNull();
    const aung = screen.getByRole('heading', { name: 'Ko Aung' }).closest('article') as HTMLElement;
    const min = screen.getByRole('heading', { name: 'Ko Min' }).closest('article') as HTMLElement;
    expect(within(aung).getByText('Today here')).not.toBeNull();
    expect(within(min).getByText('Not here today')).not.toBeNull();
    expect(within(min).getByRole('link', { name: 'Book with Ko Min' }).getAttribute('href')).toBe(
      `/en/book?branch=B3&barber=${ID.koMin}`,
    );
  });

  it('without today_here the shifts of today decide', () => {
    const elsewhere = barber({
      today_here: null,
      today_branches: [
        {
          code: 'B1',
          name_mm: 'ပွိုင့် 1.0',
          name_en: 'Point 1.0',
          starts_at: '2026-10-05T09:00:00+06:30',
          ends_at: '2026-10-05T12:00:00+06:30',
        },
      ],
    });
    view(branchPage({}, { barbers: [elsewhere] }));
    expect(screen.getByText('Not here today')).not.toBeNull();
  });
});
