// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderSite } from '../../test/render-site';
import { ID, branch, closure, site, week } from '../../test/site-fixtures';
import { BookCta } from './BookCta';
import { BranchCard } from './BranchCard';
import { BranchesSection } from './BranchesSection';
import { Hero } from './Hero';
import { HomeClosureBanners } from './HomeClosureBanners';
import { HowBookingWorks } from './HowBookingWorks';
import { OpenStatus } from './OpenStatus';
import { ServicesOverview } from './ServicesOverview';

// add-public-website-pages tasks 5.1 – 5.4 — the home page's pieces: "Open now" (spec "\"Open now\" is computed in the
// browser …"), the Book link, the hero, a branch card, the closure banner, how booking works and the services
// overview. Monday 05/Oct/2026, 10:00 AM in Yangon unless a test says otherwise.
const hours = week();
const LABEL = 'Book with Ko Aung';

describe('OpenStatus', () => {
  const status = (now: string | null, locale: 'en' | 'my' = 'en', closures = [closure()]) =>
    renderSite(<OpenStatus hours={hours} closures={closures} />, { now, locale });

  it('Scenario: A device in another time zone — Open now · closes 9:00 PM at 10:00 AM in Yangon', () => {
    status('2026-10-05T03:30:00Z');
    expect(screen.getByText('Open now · closes 9:00 PM')).not.toBeNull();
  });

  it('Scenario: Before opening', () => {
    status('2026-10-05T08:30:00+06:30');
    expect(screen.getByText('Closed now · opens 9:00 AM today')).not.toBeNull();
  });

  it('Scenario: After closing it names tomorrow', () => {
    status('2026-10-05T21:00:00+06:30');
    expect(screen.getByText('Closed now · opens 9:00 AM tomorrow')).not.toBeNull();
  });

  it('Scenario: A closure day', () => {
    status('2026-10-12T11:00:00+06:30');
    expect(screen.getByText('Closed today — Closed (test)')).not.toBeNull();
  });

  it('a Monday-closed branch names the weekday it opens next after a closure', () => {
    status('2026-10-13T21:30:00+06:30', 'en', [
      closure({ start_date: '2026-10-14', end_date: '2026-10-14' }),
    ]);
    expect(screen.getByText('Closed now · opens 9:00 AM Thu')).not.toBeNull();
  });

  it('the Myanmar text', () => {
    status('2026-10-05T10:00:00+06:30', 'my');
    expect(screen.getByText('ယခု ဖွင့်ထားပါတယ် · 9:00 PM ပိတ်မည်')).not.toBeNull();
  });

  it('the server render has no status, only room for it', () => {
    const { container } = status(null);
    expect(container.querySelector('[data-slot="open-status"]')?.textContent).toBe('');
  });

  it('a branch without hours shows no status', () => {
    const { container } = renderSite(<OpenStatus hours={[]} closures={[]} />);
    expect(container.innerHTML).toBe('');
  });
});

describe('BookCta', () => {
  it('is a link with the branch and the barber in the address', () => {
    renderSite(
      <BookCta locale="en" branch="B3" barber={ID.koAung}>
        {LABEL}
      </BookCta>,
    );
    const link = screen.getByRole('link', { name: LABEL });
    expect(link.getAttribute('href')).toBe(`/en/book?branch=B3&barber=${ID.koAung}`);
  });

  it('is the filled primary button by default: black with white text through the tokens', () => {
    renderSite(<BookCta locale="my">{LABEL}</BookCta>);
    const link = screen.getByRole('link');
    expect(link.className).toContain('bg-primary');
    expect(link.className).toContain('text-primary-foreground');
    expect(link.getAttribute('href')).toBe('/my/book');
  });
});

describe('Hero', () => {
  it('Scenario: Empty hero title — the company name, in each language', () => {
    renderSite(<Hero locale="en" site={site()} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Point Barbershop');
    renderSite(<Hero locale="my" site={site()} />, { locale: 'my' });
    expect(screen.getAllByRole('heading', { level: 1 })[1]?.textContent).toBe('ပွိုင့် ဘာဘာရှော့');
  });

  it('shows the owner’s title and subtitle, Book now and Find a branch', () => {
    const base = site();
    renderSite(
      <Hero
        locale="en"
        site={site({
          content: {
            ...base.content,
            hero_title: { mm: 'ခေါင်းစဉ်', en: 'A sharp cut' },
            hero_subtitle: { mm: 'စာ', en: 'Walk in or book' },
          },
        })}
      />,
    );
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('A sharp cut');
    expect(screen.getByText('Walk in or book')).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Book now' }).getAttribute('href')).toBe('/en/book');
    expect(screen.getByRole('link', { name: 'Find a branch' }).getAttribute('href')).toBe(
      '#branches',
    );
  });

  it('has no image without a cover and the cover without text on it when there is one', () => {
    const none = renderSite(<Hero locale="en" site={site()} />);
    expect(none.container.querySelector('img')).toBeNull();
    none.unmount();
    const base = site();
    const withCover = renderSite(
      <Hero
        locale="en"
        site={site({ content: { ...base.content, cover_image_url: '/media/cover-a.jpg' } })}
      />,
    );
    const image = withCover.container.querySelector('img');
    expect(image?.getAttribute('src')).toBe('/media/cover-a.jpg');
    expect(image?.getAttribute('alt')).toBe('');
  });
});

describe('BranchCard', () => {
  it('Scenario: Directions without a map link — a maps address for the coordinates', () => {
    renderSite(<BranchCard locale="en" branch={branch('B3')} />);
    const card = screen.getByRole('article');
    expect(within(card).getByRole('link', { name: 'Directions' }).getAttribute('href')).toBe(
      'https://www.google.com/maps/search/?api=1&query=16.8409,96.1735',
    );
  });

  it('uses the admin’s map link when there is one', () => {
    renderSite(
      <BranchCard locale="en" branch={branch('B3', { map_url: 'https://maps.example/b3' })} />,
    );
    expect(screen.getByRole('link', { name: 'Directions' }).getAttribute('href')).toBe(
      'https://maps.example/b3',
    );
  });

  it('shows the name linking to the branch page, the address, Call, Book and the status', () => {
    renderSite(<BranchCard locale="en" branch={branch('B3')} />);
    expect(screen.getByRole('link', { name: 'Point 3.0' }).getAttribute('href')).toBe(
      '/en/branches/B3',
    );
    expect(screen.getByText('No. 3, Example Road')).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Call' }).getAttribute('href')).toBe(
      'tel:+95977000003',
    );
    expect(screen.getByRole('link', { name: 'Book' }).getAttribute('href')).toBe(
      '/en/book?branch=B3',
    );
    expect(screen.getByText('Open now · closes 9:00 PM')).not.toBeNull();
  });

  it('has no Directions button without a link or coordinates, and no Call without a phone', () => {
    renderSite(<BranchCard locale="en" branch={branch('B1', { phone: null })} />);
    expect(screen.queryByRole('link', { name: 'Directions' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Call' })).toBeNull();
  });

  it('Scenario: Eight days ahead — the card still shows the closure notice', () => {
    renderSite(
      <BranchCard
        locale="en"
        branch={branch('B3', { closures: [closure({ start_date: '2026-10-13' })] })}
      />,
    );
    expect(screen.getByRole('note').textContent).toContain('Point 3.0 is closed 13/Oct/2026');
  });
});

describe('BranchesSection', () => {
  it('lists the branches in code order under the anchor #branches', () => {
    const { container } = renderSite(
      <BranchesSection locale="en" branches={[branch('B3'), branch('B1'), branch('B2')]} />,
    );
    expect(container.querySelector('section')?.id).toBe('branches');
    expect(screen.getAllByRole('article').map((card) => card.getAttribute('data-branch'))).toEqual([
      'B1',
      'B2',
      'B3',
    ]);
  });
});

describe('HomeClosureBanners', () => {
  const banners = (branches = [branch('B3')], now: string | null = '2026-10-05T10:00:00+06:30') =>
    renderSite(<HomeClosureBanners locale="en" branches={branches} />, { now });

  it('Scenario: A closure next week — 7 days ahead shows the banner', () => {
    banners();
    expect(screen.getByRole('note').textContent).toContain(
      'Point 3.0 is closed 12/Oct/2026 – 13/Oct/2026 · Closed (test)',
    );
  });

  it('Scenario: Eight days ahead — no banner', () => {
    const { container } = banners([
      branch('B3', { closures: [closure({ start_date: '2026-10-13', end_date: '2026-10-14' })] }),
    ]);
    expect(container.innerHTML).toBe('');
  });

  it('a current closure shows, a past one does not', () => {
    banners([
      branch('B3', { closures: [closure({ start_date: '2026-10-04', end_date: '2026-10-05' })] }),
    ]);
    expect(screen.getAllByRole('note')).toHaveLength(1);
  });

  it('a closure that ended yesterday is not shown', () => {
    const { container } = banners([
      branch('B3', { closures: [closure({ start_date: '2026-10-01', end_date: '2026-10-04' })] }),
    ]);
    expect(container.innerHTML).toBe('');
  });

  it('waits for the browser clock', () => {
    const { container } = banners([branch('B3')], null);
    expect(container.innerHTML).toBe('');
  });
});

describe('HowBookingWorks', () => {
  it('Scenario: The strip in English — the three steps and the line, in order', () => {
    renderSite(<HowBookingWorks />);
    expect(screen.getByRole('heading', { name: 'How booking works' })).not.toBeNull();
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Choose service and barber',
      'Pick a time',
      'Enter your name and phone. Pay at the shop.',
    ]);
    expect(
      screen.getByText(
        "No account needed. We don't send SMS — you'll get a link to manage your booking.",
      ),
    ).not.toBeNull();
  });
});

describe('ServicesOverview', () => {
  const services = site().services;

  it('Scenario: A category of four — Haircut, Shave and Hair wash, no amount', () => {
    renderSite(<ServicesOverview locale="en" groups={services} />);
    expect(screen.getByRole('heading', { name: 'Services', level: 3 })).not.toBeNull();
    expect(
      screen.getAllByRole('listitem').map((item) => item.querySelector('span')?.textContent),
    ).toEqual(['Haircut', 'Shave', 'Hair wash']);
    expect(screen.queryByText('Hair colour')).toBeNull();
    expect(document.body.textContent).not.toMatch(/\bKs\b|\d,\d{3}/);
  });

  it('shows the duration, a range across branches, and the note "Prices by branch" linking to the branches', () => {
    renderSite(<ServicesOverview locale="en" groups={services} />);
    expect(screen.getByText('30 min – 40 min')).not.toBeNull();
    expect(screen.getByText('20 min')).not.toBeNull();
    const notes = screen.getAllByRole('link', { name: 'Prices by branch' });
    expect(notes).toHaveLength(3);
    expect(notes[0]?.getAttribute('href')).toBe('#branches');
  });

  it('shows no prices even when the owner shows prices elsewhere (the payload has none)', () => {
    const base = site({ toggles: { show_prices: true, show_barbers: false } });
    renderSite(<ServicesOverview locale="en" groups={base.services} />);
    expect(document.body.textContent).not.toContain('Ks');
  });

  it('is empty without services', () => {
    const { container } = renderSite(<ServicesOverview locale="en" groups={[]} />);
    expect(container.innerHTML).toBe('');
  });
});
