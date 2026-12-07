// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PEOPLE } from '../../test/employee-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import {
  EMPTY_SEARCH,
  KO_AUNG_HIT,
  KO_MIN_HIT,
  MA_SU_BOOKING,
  MA_SU_CUSTOMER,
  SALE_00006,
  SU_RESULT,
} from '../../test/search-fixtures';
import { mockViewport } from '../../test/viewport';
import { recentSearches } from '../../lib/search/recent';

// add-global-search tasks 3.2 – 3.5 and 5.2 — the search box (AD-NAV-05 · AD-LAY-01 · AD-A11Y-04 · AD-STATE-01 / 03 ·
// owners GS5 and GS-B): "Search results are grouped, keyboard navigable and open the record", "The search box
// sits in the top bar and opens full screen on a phone", "The search box waits for two characters and explains no
// result and a failure", "Recent searches are kept only in the open tab". Ma Hnin, 05/Oct/2026.
const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/today',
  useSearchParams: () => new URLSearchParams(),
}));
const { GlobalSearch, GlobalSearchButton } = await import('./GlobalSearch');

const ME = PEOPLE.hnin;
const SEARCH = (q: string) => `GET /api/v1/search?q=${encodeURIComponent(q)}`;
const SALE_RESULT = { ...EMPTY_SEARCH, sales: [SALE_00006] };

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  push.mockReset();
  window.sessionStorage.clear();
  window.localStorage.clear();
  mockViewport(1280);
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const requests = () =>
  fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}`);
const field = () => screen.getByRole('combobox');
const type = (text: string) => fireEvent.change(field(), { target: { value: text } });
const key = (name: string, init: object = {}) => fireEvent.keyDown(field(), { key: name, ...init });
const show = (routes: Parameters<typeof routeFetch>[1]) => {
  routeFetch(fetchMock, routes);
  renderPos(<GlobalSearch />, { me: ME });
};

describe('The top-bar search', () => {
  it('Scenario: Ma Hnin looks for Ma Su — Customers and Bookings, and no Sales or Employees heading', async () => {
    show({ [SEARCH('su')]: json(200, SU_RESULT) });
    type('su');
    await screen.findByTestId(`search-option-customer-${MA_SU_CUSTOMER.id}`);
    expect(
      screen
        .getAllByRole('group')
        .map(
          (group) =>
            document.getElementById(group.getAttribute('aria-labelledby') ?? '')?.textContent,
        ),
    ).toStrictEqual(['Customers', 'Bookings']);
    expect(field().getAttribute('aria-expanded')).toBe('true');
    expect(field().getAttribute('aria-controls')).toBe(screen.getByRole('listbox').id);
  });

  it('Scenario: The keyboard opens the booking — ArrowDown twice and Enter put drawer=booking:<id> in the address', async () => {
    show({ [SEARCH('su')]: json(200, SU_RESULT) });
    type('su');
    await screen.findByRole('listbox');
    key('ArrowDown');
    key('ArrowDown');
    expect(field().getAttribute('aria-activedescendant')).toBe(
      screen.getByTestId(`search-option-booking-${MA_SU_BOOKING.id}`).id,
    );
    key('Enter');
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith(`/today?drawer=booking:${MA_SU_BOOKING.id}`);
  });

  it('ArrowUp from the top goes to the last result, ArrowDown from the last to the first', async () => {
    show({ [SEARCH('ko')]: json(200, { ...EMPTY_SEARCH, employees: [KO_AUNG_HIT, KO_MIN_HIT] }) });
    type('ko');
    await screen.findByRole('listbox');
    key('ArrowUp');
    expect(
      screen.getByTestId(`search-option-employee-${KO_MIN_HIT.id}`).getAttribute('aria-selected'),
    ).toBe('true');
    key('ArrowDown');
    expect(
      screen.getByTestId(`search-option-employee-${KO_AUNG_HIT.id}`).getAttribute('aria-selected'),
    ).toBe('true');
  });

  it('Scenario: A receipt number opens the sale — /sales/<id>', async () => {
    show({ [SEARCH('B3-2026-SEP-00006')]: json(200, SALE_RESULT) });
    type('B3-2026-SEP-00006');
    fireEvent.click(await screen.findByTestId(`search-option-sale-${SALE_00006.id}`));
    expect(push).toHaveBeenCalledWith(`/sales/${SALE_00006.id}`);
  });

  it('an employee opens /employees/<id> — by click and by the keyboard (part A2 group, task 5.2)', async () => {
    show({ [SEARCH('ko')]: json(200, { ...EMPTY_SEARCH, employees: [KO_AUNG_HIT, KO_MIN_HIT] }) });
    type('ko');
    expect((await screen.findByTestId(`search-group-employees`)).textContent).toBe(
      'EmployeesKo Aung·E004Ko Min·E005',
    );
    fireEvent.click(screen.getByTestId(`search-option-employee-${KO_AUNG_HIT.id}`));
    expect(push).toHaveBeenLastCalledWith(`/employees/${KO_AUNG_HIT.id}`);
    type('ko');
    await screen.findByRole('listbox');
    key('ArrowDown');
    key('ArrowDown');
    key('Enter');
    expect(push).toHaveBeenLastCalledWith(`/employees/${KO_MIN_HIT.id}`);
  });

  it('Scenario: Esc closes the results', async () => {
    show({ [SEARCH('su')]: json(200, SU_RESULT) });
    type('su');
    await screen.findByRole('listbox');
    key('Escape');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(field().getAttribute('aria-expanded')).toBe('false');
    expect(field().getAttribute('aria-controls')).toBeNull();
  });

  it('opening a result closes the results and empties the field', async () => {
    show({ [SEARCH('su')]: json(200, SU_RESULT) });
    type('su');
    fireEvent.click(await screen.findByTestId(`search-option-customer-${MA_SU_CUSTOMER.id}`));
    expect(push).toHaveBeenCalledWith(`/customers/${MA_SU_CUSTOMER.id}`);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect((field() as HTMLInputElement).value).toBe('');
  });
});

describe('The states and the request rules', () => {
  it('Scenario: One character sends nothing — and no result is shown', async () => {
    show({});
    type('s');
    await new Promise((resolve) => setTimeout(resolve, 450));
    expect(requests()).toStrictEqual([]);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.queryByTestId('search-empty')).toBeNull();
  });

  it('Enter sends at once, without the 300 ms wait', async () => {
    show({ [SEARCH('su')]: json(200, SU_RESULT) });
    type('su');
    key('Enter');
    await waitFor(() => expect(requests()).toStrictEqual([SEARCH('su')]), { timeout: 200 });
  });

  it('Scenario: Nothing found — after one request, No results for “zzz”.', async () => {
    show({ [SEARCH('zzz')]: json(200, EMPTY_SEARCH) });
    type('zzz');
    expect((await screen.findByTestId('search-empty')).textContent).toBe('No results for “zzz”.');
    expect(requests()).toStrictEqual([SEARCH('zzz')]);
  });

  it('Scenario: The server fails — the error text with Retry and the 8-character error ID; Retry sends the same request again', async () => {
    let calls = 0;
    show({
      [SEARCH('su')]: () => {
        calls += 1;
        return calls === 1 ? json(500, problem(500, 'internal_error')) : json(200, SU_RESULT);
      },
    });
    type('su');
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Error ID: 0199a3f2')).toBeDefined();
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await screen.findByTestId(`search-option-customer-${MA_SU_CUSTOMER.id}`);
    expect(requests()).toStrictEqual([SEARCH('su'), SEARCH('su')]);
  });

  it('a skeleton of the groups shows after 400 ms of waiting for the answer', async () => {
    show({ [SEARCH('su')]: () => new Promise<Response>(() => undefined) });
    const { container } = { container: document.body };
    type('su');
    await waitFor(() => expect(requests()).toStrictEqual([SEARCH('su')]));
    expect(container.querySelector('[data-slot="skeleton-group"]')).not.toBeNull();
    await waitFor(
      () => expect(container.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThan(0),
      {
        timeout: 1500,
      },
    );
  });

  it('the placeholder is the shared “Search”, in Myanmar too', () => {
    show({});
    expect(field().getAttribute('placeholder')).toBe('Search');
  });
});

describe('Recent searches', () => {
  it('Scenario: The two last searches — B3-2026-SEP-00006 above su; choosing su shows Ma Su’s results again', async () => {
    show({
      [SEARCH('su')]: json(200, SU_RESULT),
      [SEARCH('B3-2026-SEP-00006')]: json(200, SALE_RESULT),
    });
    type('su');
    fireEvent.click(await screen.findByTestId(`search-option-customer-${MA_SU_CUSTOMER.id}`));
    type('B3-2026-SEP-00006');
    fireEvent.click(await screen.findByTestId(`search-option-sale-${SALE_00006.id}`));
    fireEvent.focus(field());
    const list = await screen.findByTestId('search-recent');
    expect(
      within(list)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toStrictEqual(['B3-2026-SEP-00006', 'su']);
    fireEvent.click(screen.getByTestId('search-recent-1'));
    expect((field() as HTMLInputElement).value).toBe('su');
    await screen.findByTestId(`search-option-customer-${MA_SU_CUSTOMER.id}`);
  });

  it('a search is recorded only when a result is opened — typing alone records nothing', async () => {
    show({ [SEARCH('su')]: json(200, SU_RESULT) });
    type('su');
    await screen.findByRole('listbox');
    expect(recentSearches(ME.user.id)).toStrictEqual([]);
    fireEvent.click(screen.getByTestId(`search-option-customer-${MA_SU_CUSTOMER.id}`));
    expect(recentSearches(ME.user.id)).toStrictEqual(['su']);
  });

  it('Scenario: Nothing outlives the tab — localStorage holds no key with su', async () => {
    show({ [SEARCH('su')]: json(200, SU_RESULT) });
    type('su');
    fireEvent.click(await screen.findByTestId(`search-option-customer-${MA_SU_CUSTOMER.id}`));
    expect(window.localStorage.length).toBe(0);
  });

  it('a blocked sessionStorage leaves the box working', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    show({ [SEARCH('su')]: json(200, SU_RESULT) });
    type('su');
    fireEvent.click(await screen.findByTestId(`search-option-customer-${MA_SU_CUSTOMER.id}`));
    expect(push).toHaveBeenCalledWith(`/customers/${MA_SU_CUSTOMER.id}`);
    vi.restoreAllMocks();
  });
});

describe('The shortcut and the phone', () => {
  it('Scenario: The shortcut on a laptop — Ctrl + K and ⌘ + K move the focus into the field', () => {
    show({});
    expect(document.activeElement).not.toBe(field());
    fireEvent.keyDown(document, { key: 'k', ctrlKey: true });
    expect(document.activeElement).toBe(field());
    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(document, { key: 'K', metaKey: true });
    expect(document.activeElement).toBe(field());
  });

  it('Ctrl + K is ignored while a dialog is open', () => {
    show({});
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.append(dialog);
    fireEvent.keyDown(document, { key: 'k', ctrlKey: true });
    expect(document.activeElement).not.toBe(field());
    dialog.remove();
  });

  it('Ctrl + K does nothing below 768 px, where the field is hidden', () => {
    mockViewport(360);
    show({});
    fireEvent.keyDown(document, { key: 'k', ctrlKey: true });
    expect(document.activeElement).not.toBe(field());
  });

  it('Scenario: Full screen on a phone — the button opens a search with the field focused; closing returns to the page', async () => {
    mockViewport(360);
    routeFetch(fetchMock, { [SEARCH('su')]: json(200, SU_RESULT) });
    renderPos(<GlobalSearchButton />, { me: PEOPLE.aung });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    const dialog = await screen.findByRole('dialog', { name: 'Search' });
    await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole('combobox')));
    fireEvent.change(within(dialog).getByRole('combobox'), { target: { value: 'su' } });
    fireEvent.click(
      await within(dialog).findByTestId(`search-option-customer-${MA_SU_CUSTOMER.id}`),
    );
    expect(push).toHaveBeenCalledWith(`/customers/${MA_SU_CUSTOMER.id}`);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('the sheet closes with its Close button', async () => {
    mockViewport(360);
    renderPos(<GlobalSearchButton />, { me: PEOPLE.aung });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
