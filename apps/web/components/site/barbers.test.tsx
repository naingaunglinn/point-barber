// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderSite } from '../../test/render-site';
import { ID, barber } from '../../test/site-fixtures';
import { BarberCard } from './BarberCard';
import { BarbersSection } from './BarbersSection';
import { RatingRow } from './RatingRow';

// add-public-website-pages task 5.5 — spec "The barbers section shows public barber cards with their branch today
// and a shop rating" (FE-HOME-05 · FE-CMP-02a · FE-COPY-03 · owner PS2 = B).
const koMin = barber({
  id: ID.koMin,
  name_mm: 'ကိုမင်း',
  name_en: 'Ko Min',
  photo_url: null,
  public_rating: null,
  today_branches: [],
  specialty_en: null,
  book_url: '/book?branch=B3&barber=min',
});

describe('BarberCard', () => {
  it('Scenario: A rated barber — Today at Point 3.0, 4.5 with Point rating, Book with Ko Aung', () => {
    renderSite(<BarberCard locale="en" barber={barber()} />);
    expect(screen.getByText('Today at Point 3.0')).not.toBeNull();
    expect(screen.getByText('4.5')).not.toBeNull();
    expect(screen.getByText('Point rating')).not.toBeNull();
    const link = screen.getByRole('link', { name: 'Book with Ko Aung' });
    expect(link.getAttribute('href')).toBe(`/en/book?branch=B3&barber=${ID.koAung}`);
  });

  it('Scenario: No rating, no shift — Off today · usually at Point 3.0 and no rating row', () => {
    const { container } = renderSite(<BarberCard locale="en" barber={koMin} />);
    expect(screen.getByText('Off today · usually at Point 3.0')).not.toBeNull();
    expect(container.querySelector('[data-slot="rating-row"]')).toBeNull();
    expect(screen.getByRole('link', { name: 'Book with Ko Min' }).getAttribute('href')).toBe(
      `/en/book?branch=B3&barber=${ID.koMin}`,
    );
  });

  it('Scenario: No photo — no image area, no initials, the card starts with the name', () => {
    const { container } = renderSite(<BarberCard locale="my" barber={koMin} />, { locale: 'my' });
    expect(container.querySelector('img')).toBeNull();
    const card = screen.getByRole('article');
    expect(card.firstElementChild?.firstElementChild?.textContent).toBe('ကိုမင်း');
    expect(screen.getByText('ဒီနေ့ နားရက် · ပုံမှန် ပွိုင့် 3.0 မှာ')).not.toBeNull();
  });

  it('a split day shows both branches in shift order', () => {
    const split = barber({
      today_branches: [
        {
          code: 'B1',
          name_mm: 'ပွိုင့် 1.0',
          name_en: 'Point 1.0',
          starts_at: '2026-10-05T09:00:00+06:30',
          ends_at: '2026-10-05T12:00:00+06:30',
        },
        {
          code: 'B3',
          name_mm: 'ပွိုင့် 3.0',
          name_en: 'Point 3.0',
          starts_at: '2026-10-05T13:00:00+06:30',
          ends_at: '2026-10-05T21:00:00+06:30',
        },
      ],
    });
    renderSite(<BarberCard locale="en" barber={split} />);
    expect(screen.getByText('Today at Point 1.0 · Point 3.0')).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Book with Ko Aung' }).getAttribute('href')).toContain(
      'branch=B1',
    );
  });

  it('shows the photo as a square image and the specialty; never a phone or an e-mail', () => {
    const { container } = renderSite(<BarberCard locale="en" barber={barber()} />);
    expect(container.querySelector('img')?.getAttribute('src')).toBe('/media/photo-aung.jpg');
    expect(screen.getByText('Fades and classic cuts')).not.toBeNull();
    expect(container.querySelector('a[href^="tel:"], a[href^="mailto:"]')).toBeNull();
  });

  it('a long specialty is clamped to 3 lines with More, which opens it', () => {
    const long =
      'Classic cuts and fades, beard shaping, hot-towel shaves and long-hair trims. '.repeat(2);
    renderSite(<BarberCard locale="en" barber={barber({ specialty_en: long })} />);
    const text = screen.getByText(long.trim());
    expect(text.className).toContain('line-clamp-3');
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(text.className).not.toContain('line-clamp-3');
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
  });
});

describe('RatingRow', () => {
  it('the row’s accessible name is "Point rating 4.5 of 5"', () => {
    renderSite(<RatingRow rating={4.5} />);
    expect(screen.getByRole('img', { name: 'Point rating 4.5 of 5' })).not.toBeNull();
  });

  it('writes the Myanmar caption and name', () => {
    renderSite(<RatingRow rating={4} />, { locale: 'my' });
    expect(
      screen.getByRole('img', { name: 'Point ရဲ့ သတ်မှတ်ချက် 4.0 (5 ပွင့်အနက်)' }),
    ).not.toBeNull();
  });
});

describe('BarbersSection', () => {
  it('shows the cards of the barbers it is given', () => {
    renderSite(<BarbersSection locale="en" barbers={[barber(), koMin]} />);
    expect(screen.getByRole('heading', { name: 'Our barbers' })).not.toBeNull();
    expect(screen.getAllByRole('article')).toHaveLength(2);
  });

  it('shows at most 12', () => {
    const many = Array.from({ length: 14 }, (_, index) =>
      barber({ id: `0199a3f2-0000-7000-8000-0000000000${String(index).padStart(2, '0')}` }),
    );
    renderSite(<BarbersSection locale="en" barbers={many} />);
    expect(screen.getAllByRole('article')).toHaveLength(12);
  });

  it('shows nothing when there are no public barbers (the switch is off)', () => {
    const { container } = renderSite(<BarbersSection locale="en" barbers={[]} />);
    expect(container.innerHTML).toBe('');
  });
});
