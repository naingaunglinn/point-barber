// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { GlobalSearchResult } from '@point/shared';

import {
  EMPTY_SEARCH,
  KO_AUNG_HIT,
  KO_MIN_HIT,
  MA_SU_BOOKING,
  MA_SU_CUSTOMER,
  SALE_00006,
  SU_RESULT,
} from '../../test/search-fixtures';
import { renderStaff } from '../../test/render';
import { SearchResults, searchGroups } from './SearchResults';

// add-global-search tasks 3.2 and 5.2 — "Search results are grouped, keyboard navigable and open the record" (AD-NAV-05 ·
// AD-NAV-06 · AD-LIST-03 · AD-CMP-05 · AD-FMT-01 … 04): the groups in the order Customers, Bookings, Sales,
// Employees, an empty group not shown, the rows as the spec writes them.
afterEach(cleanup);

const FULL: GlobalSearchResult = {
  customers: [MA_SU_CUSTOMER],
  bookings: [MA_SU_BOOKING],
  sales: [SALE_00006],
  employees: [KO_AUNG_HIT, KO_MIN_HIT],
};

function show(result = FULL, activeIndex = -1, onChoose = vi.fn()) {
  renderStaff(
    <SearchResults
      groups={searchGroups(result)}
      activeIndex={activeIndex}
      listboxId="list"
      optionId={(index) => `option-${String(index)}`}
      onChoose={onChoose}
    />,
  );
  return onChoose;
}

/** The names of the groups on screen, in order (a group is named by its label — aria-labelledby). */
const groupNames = () =>
  screen
    .getAllByRole('group')
    .map(
      (group) => document.getElementById(group.getAttribute('aria-labelledby') ?? '')?.textContent,
    );

describe('SearchResults', () => {
  it('Scenario: The groups in the order of AD-NAV-05 — Customers, Bookings, Sales, Employees', () => {
    show();
    expect(groupNames()).toStrictEqual(['Customers', 'Bookings', 'Sales', 'Employees']);
  });

  it('Scenario: Ma Hnin looks for Ma Su — Customers and Bookings, no Sales or Employees heading', () => {
    show(SU_RESULT);
    expect(groupNames()).toStrictEqual(['Customers', 'Bookings']);
    expect(screen.getByTestId(`search-option-customer-${MA_SU_CUSTOMER.id}`).textContent).toBe(
      'Ma Su·09 7712 3456',
    );
    const booking = screen.getByTestId(`search-option-booking-${MA_SU_BOOKING.id}`);
    expect(booking.textContent).toBe('Ma Su·12/Oct/2026 2:00 PM·Booked');
  });

  it('a sale shows its receipt number, finish date and total — B3-2026-SEP-00006 · 28/Sep/2026 · 15,000 Ks', () => {
    show();
    expect(screen.getByTestId(`search-option-sale-${SALE_00006.id}`).textContent).toBe(
      'B3-2026-SEP-00006·28/Sep/2026·15,000 Ks',
    );
  });

  it('an employee shows the display name and the code, and a hit without a code just the name', () => {
    show({ ...EMPTY_SEARCH, employees: [KO_AUNG_HIT, { ...KO_MIN_HIT, subtitle: null }] });
    expect(screen.getByTestId(`search-option-employee-${KO_AUNG_HIT.id}`).textContent).toBe(
      'Ko Aung·E004',
    );
    expect(screen.getByTestId(`search-option-employee-${KO_MIN_HIT.id}`).textContent).toBe(
      'Ko Min',
    );
  });

  it('a result with no rows has no group at all', () => {
    expect(searchGroups(EMPTY_SEARCH)).toStrictEqual([]);
  });

  it('is a listbox of options grouped by their heading, the active one selected', () => {
    show(FULL, 2);
    const list = screen.getByRole('listbox');
    expect(
      within(list)
        .getAllByRole('option')
        .map((option) => option.getAttribute('aria-selected')),
    ).toStrictEqual(['false', 'false', 'true', 'false', 'false']);
    expect(
      within(screen.getByRole('group', { name: 'Sales' })).getAllByRole('option'),
    ).toHaveLength(1);
    expect(screen.getAllByRole('option').map((option) => option.id)).toStrictEqual([
      'option-0',
      'option-1',
      'option-2',
      'option-3',
      'option-4',
    ]);
  });

  it('choosing a row reports its kind and id', () => {
    const onChoose = show();
    fireEvent.click(screen.getByTestId(`search-option-employee-${KO_AUNG_HIT.id}`));
    expect(onChoose).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'employee', id: KO_AUNG_HIT.id }),
    );
  });

  it('Myanmar headings in the Myanmar language', () => {
    renderStaff(
      <SearchResults
        groups={searchGroups(FULL)}
        activeIndex={-1}
        listboxId="list"
        optionId={(index) => `option-${String(index)}`}
        onChoose={vi.fn()}
      />,
      { locale: 'my' },
    );
    expect(groupNames()).toStrictEqual(['ဧည့်သည်', 'Booking', 'အရောင်း', 'ဝန်ထမ်း']);
  });
});
