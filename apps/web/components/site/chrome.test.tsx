// @vitest-environment jsdom
import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderSite } from '../../test/render-site';
import { branch, closure, site } from '../../test/site-fixtures';
import { AnnouncementBar } from './AnnouncementBar';
import { ClosureNotice } from './ClosureNotice';
import { SiteFooter } from './SiteFooter';
import { SiteHeader } from './SiteHeader';
import { SiteLanguageSwitch, pageIn } from './SiteLanguageSwitch';

// add-public-website-pages tasks 4.4 – 4.6 — the language switch, the header, the footer, the announcement bar and
// the closure notice (specs "The language switch …", "The header …", "The footer …", "The announcement bar …",
// "Closure notices …").
const navigation = vi.hoisted(() => ({ pathname: '/my/branches/B3', search: '' }));
vi.mock('next/navigation', () => ({
  usePathname: () => navigation.pathname,
  useSearchParams: () => new URLSearchParams(navigation.search),
}));

beforeEach(() => {
  navigation.pathname = '/my/branches/B3';
  navigation.search = '';
});

const company = { name_mm: 'ပွိုင့် ဘာဘာရှော့', name_en: 'Point Barbershop', logo_url: null };

describe('SiteLanguageSwitch', () => {
  it('Scenario: Switch on the branch page — each language is a link to the same page', () => {
    renderSite(<SiteLanguageSwitch locale="my" />, { locale: 'my' });
    const nav = screen.getByRole('navigation', { name: 'ဘာသာစကား' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(['မြန်မာ', 'EN']);
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/my/branches/B3',
      '/en/branches/B3',
    ]);
    expect(links[0]?.getAttribute('aria-current')).toBe('true');
    expect(links[1]?.getAttribute('lang')).toBe('en');
  });

  it('keeps the query and the path', () => {
    expect(pageIn('en', '/my/book', 'branch=b3')).toBe('/en/book?branch=b3');
    expect(pageIn('my', '/en', '')).toBe('/my');
    expect(pageIn('en', '/site/my/branches/B3', '')).toBe('/en/branches/B3');
  });

  afterEach(() => {
    document.cookie = 'NEXT_LOCALE=; Max-Age=0; Path=/';
  });

  it('a tap writes the cookie NEXT_LOCALE — the only cookie of the site', () => {
    renderSite(<SiteLanguageSwitch locale="my" />, { locale: 'my' });
    const english = screen.getByRole('link', { name: 'English' });
    english.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(english);
    expect(document.cookie).toBe('NEXT_LOCALE=en');
  });
});

describe('SiteHeader', () => {
  it('Scenario: No logo yet — the company name links home', () => {
    renderSite(<SiteHeader locale="en" company={company} />);
    expect(screen.getByRole('link', { name: 'Point Barbershop' }).getAttribute('href')).toBe('/en');
  });

  it('shows the logo with the name as its text when the company has one', () => {
    renderSite(<SiteHeader locale="en" company={{ ...company, logo_url: '/media/logo-a.png' }} />);
    expect(screen.getByRole('img', { name: 'Point Barbershop' }).getAttribute('src')).toBe(
      '/media/logo-a.png',
    );
  });

  it('Branches goes to the branch section; Book now is last and is a link to the booking entry', () => {
    renderSite(<SiteHeader locale="en" company={company} />);
    expect(screen.getAllByRole('link', { name: 'Branches' })[0]?.getAttribute('href')).toBe(
      '/en#branches',
    );
    const links = within(screen.getByRole('banner')).getAllByRole('link');
    const last = links[links.length - 1];
    expect(last?.textContent).toContain('Book now');
    expect(last?.getAttribute('href')).toBe('/en/book');
    expect(last?.className).toContain('bg-primary');
  });

  it('on a phone Branches sits in a menu that opens and closes', () => {
    renderSite(<SiteHeader locale="en" company={company} />);
    const menu = screen.getByRole('button', { name: 'Menu' });
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(document.getElementById('site-menu')).toBeNull();
    fireEvent.click(menu);
    expect(menu.getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById('site-menu')).not.toBeNull();
  });
});

describe('SiteFooter', () => {
  it('Scenario: TikTok in the footer — the social links and the branch phone are links', () => {
    renderSite(<SiteFooter locale="en" site={site()} />);
    expect(screen.getByRole('link', { name: 'Facebook' }).getAttribute('href')).toBe(
      'https://www.facebook.com/point.test',
    );
    expect(screen.getByRole('link', { name: 'TikTok' }).getAttribute('href')).toBe(
      'https://www.tiktok.com/@point.test',
    );
    expect(screen.getByRole('link', { name: '09 7700 0003' }).getAttribute('href')).toBe(
      'tel:+95977000003',
    );
  });

  it('Viber is text unless its value starts with viber://', () => {
    renderSite(<SiteFooter locale="en" site={site()} />);
    expect(screen.queryByRole('link', { name: 'Viber' })).toBeNull();
    expect(screen.getByText(/Viber · 09 400 000 111/)).not.toBeNull();
  });

  it('a viber:// value is a link, and a value that is not http(s) is not', () => {
    const social_links = {
      viber: 'viber://chat?number=%2B959400000111',
      instagram: 'javascript:alert(1)',
    };
    renderSite(
      <SiteFooter locale="en" site={site({ company: { ...site().company, social_links } })} />,
    );
    expect(screen.getByRole('link', { name: 'Viber' }).getAttribute('href')).toBe(
      social_links.viber,
    );
    expect(screen.queryByRole('link', { name: 'Instagram' })).toBeNull();
  });

  it('shows the company, each public branch, the copyright and no staff contact', () => {
    const base = site();
    renderSite(
      <SiteFooter
        locale="en"
        site={site({
          company: { ...base.company, phone: '09 111 111 111', email: 'staff@point.test' },
        })}
      />,
    );
    expect(screen.getByText('Point 3.0')).not.toBeNull();
    expect(screen.getByText('No. 3, Example Road')).not.toBeNull();
    expect(screen.getByText('© 2026 Point Barbershop')).not.toBeNull();
    expect(document.body.textContent).not.toContain('09 111 111 111');
    expect(document.body.textContent).not.toContain('staff@point.test');
    expect(screen.getByRole('navigation', { name: 'Language' })).not.toBeNull();
  });
});

const announcement = {
  text_mm: 'ဒီတစ်ပတ် ညနေ ၈ နာရီ ပိတ်ပါမယ်',
  text_en: 'Closing at 8:00 PM this week',
  start_date: '2026-10-06',
  end_date: '2026-10-10',
};

describe('AnnouncementBar', () => {
  afterEach(() => {
    window.sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('shows the announcement in the page language', () => {
    renderSite(<AnnouncementBar locale="en" announcement={announcement} />);
    expect(screen.getByText('Closing at 8:00 PM this week')).not.toBeNull();
    renderSite(<AnnouncementBar locale="my" announcement={announcement} />, { locale: 'my' });
    expect(screen.getByText(announcement.text_mm)).not.toBeNull();
  });

  it('expands on a tap', () => {
    renderSite(<AnnouncementBar locale="en" announcement={announcement} />);
    const text = screen.getByRole('button', { name: announcement.text_en });
    expect(text.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(text);
    expect(text.getAttribute('aria-expanded')).toBe('true');
  });

  it('Scenario: Closed for the session — it does not come back on the next page', () => {
    const first = renderSite(<AnnouncementBar locale="en" announcement={announcement} />);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText(announcement.text_en)).toBeNull();
    first.unmount();
    renderSite(<AnnouncementBar locale="en" announcement={announcement} />);
    expect(screen.queryByText(announcement.text_en)).toBeNull();
  });

  it('blocked storage does not break it: it shows and closes', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    renderSite(<AnnouncementBar locale="en" announcement={announcement} />);
    expect(screen.getByText(announcement.text_en)).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText(announcement.text_en)).toBeNull();
  });
});

describe('ClosureNotice', () => {
  it('reads "<branch> is closed <start> – <end> · <notice>" and cannot be closed', () => {
    renderSite(<ClosureNotice locale="en" branchName="Point 3.0" closure={closure()} />);
    expect(screen.getByRole('note').textContent).toContain(
      'Point 3.0 is closed 12/Oct/2026 – 13/Oct/2026 · Closed (test)',
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('Scenario: English falls back to Myanmar', () => {
    renderSite(
      <ClosureNotice
        locale="en"
        branchName="Point 3.0"
        closure={closure({ notice_mm: 'ဝန်ထမ်းပွဲအတွက် ပိတ်ပါတယ်', notice_en: null })}
      />,
    );
    expect(screen.getByRole('note').textContent).toContain('ဝန်ထမ်းပွဲအတွက် ပိတ်ပါတယ်');
  });

  it('Myanmar page uses the Myanmar sentence', () => {
    renderSite(<ClosureNotice locale="my" branchName="ပွိုင့် 3.0" closure={closure()} />, {
      locale: 'my',
    });
    expect(screen.getByRole('note').textContent).toContain(
      'ပွိုင့် 3.0 ကို 12/Oct/2026 – 13/Oct/2026 ပိတ်ပါမယ် · ပိတ်ရက် (စမ်းသပ်)',
    );
  });
});

// The branch fixture used above must stay the scenario row.
it('the fixture B3 is the scenario row', () => {
  expect(branch('B3').phone).toBe('09 7700 0003');
});
