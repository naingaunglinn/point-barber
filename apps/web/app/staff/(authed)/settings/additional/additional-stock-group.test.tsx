// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Locale } from '@point/i18n';
import { AdjustmentReasonStatus, type MeResponse, REFUND_DAMAGED_REASON_ID } from '@point/shared';

import { renderPos, routeFetch } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';
import { kyawZinMe, listOf, maHninMe, viewOf } from '../../../../../test/settings-fixtures';
import { REASONS, STOCK_IDS } from '../../../../../test/stock-fixtures';

// add-product-lines task 7.5 — settings spec "The Stock group of Additional settings picks the write-off
// reason" (AD-SET-01 · AD-SET-04 · AD-FORM-14 · AD-PERM-02 · PL8 ★): the Stock group between Payroll &
// attendance and Dashboard, its row as a ChoiceGroup of the ACTIVE reasons (radio buttons up to 7, a
// combobox from 8) by name, the reason's name as text for a user who may not edit, the chosen id sent, and
// `reason_inactive` under the control with the reasons read again.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => '/settings/additional',
  useSearchParams: () => new URLSearchParams(),
}));
const { AdditionalSettingsScreen } = await import('./additional-settings-screen');

const KEY = 'stock.refund_damaged_reason_id';
const SETTINGS = 'GET /api/v1/settings';
const REASONS_URL = 'GET /api/v1/stock-adjustment-reasons?status=1';
const ONLY = ['attendance.default_radius_meters', KEY, 'dashboard.show_own_earnings_all'] as const;
const RETURNED = {
  id: REFUND_DAMAGED_REASON_ID,
  name_mm: 'ပျက်စီး — customer ပြန်ပေး',
  name_en: 'Damaged — customer return',
  sort_order: 1,
  status: AdjustmentReasonStatus.ACTIVE,
  used_by_setting: KEY,
  updated_at: '2026-10-01T09:00:00.000+06:30',
};
const FOUR = {
  items: [{ ...REASONS.items[0], sort_order: 1 }, RETURNED, ...REASONS.items.slice(1)],
};
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const puts = () =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method === 'PUT')
    .map(([url, init]) => [String(url), JSON.parse(String(init?.body)) as unknown]);
const reasonReads = () =>
  fetchMock.mock.calls.filter(([url]) => String(url).includes('/stock-adjustment-reasons')).length;

function open(
  me: MeResponse = kyawZinMe(),
  {
    editable = true,
    reasons = FOUR as { readonly items: readonly object[] },
    locale = 'en' as Locale,
    extra = {},
  } = {},
) {
  routeFetch(fetchMock, {
    [SETTINGS]: json(
      200,
      listOf({
        only: ONLY,
        editable,
        items: { [KEY]: { effective: REFUND_DAMAGED_REASON_ID, source: 'default' } },
      }),
    ),
    [REASONS_URL]: json(200, reasons),
    ...extra,
  });
  return renderPos(<AdditionalSettingsScreen />, { me, locale });
}

const unloadAsks = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

describe('the Stock group (task 7.5)', () => {
  it("Scenario: The admin's Stock group — between Payroll & attendance and Dashboard, radio choices, the default selected, the badge Default", async () => {
    open();
    const group = await screen.findByTestId('settings-group-stock');
    const order = screen
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent);
    expect(order).toStrictEqual(['Payroll & attendance', 'Stock', 'Dashboard']);
    const stock = within(group);
    expect(stock.getByText('Reason for damaged refunds')).toBeTruthy();
    expect(await stock.findAllByRole('radio')).toHaveLength(4);
    const selected = stock.getByRole('radio', { name: 'Damaged — customer return' });
    expect(selected.getAttribute('aria-checked')).toBe('true');
    expect(stock.getByRole('radio', { name: 'Lost' }).getAttribute('aria-checked')).toBe('false');
    expect(within(screen.getByTestId(`setting-${KEY}-source`)).getByText('Default')).toBeTruthy();
    // The id is data, never text.
    expect(group.textContent).not.toContain(REFUND_DAMAGED_REASON_ID);
  });

  it('Scenario: Entry error becomes the write-off reason — Save sends the chosen id', async () => {
    open(kyawZinMe(), {
      extra: {
        [`PUT /api/v1/settings/${KEY}`]: json(
          200,
          viewOf(KEY, {
            effective: STOCK_IDS.ENTRY_ERROR,
            company_value: STOCK_IDS.ENTRY_ERROR,
            source: 'company',
          }),
        ),
      },
    });
    const stock = within(await screen.findByTestId(`setting-${KEY}-row`));
    fireEvent.click(await stock.findByRole('radio', { name: 'Entry error' }));
    fireEvent.click(stock.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0]).toStrictEqual([`/api/v1/settings/${KEY}`, { value: STOCK_IDS.ENTRY_ERROR }]);
  });

  it('Scenario: A reason disabled meanwhile — reason_inactive under the control, the reasons read again, Lost gone', async () => {
    let list = FOUR;
    routeFetch(fetchMock, {
      [SETTINGS]: json(200, listOf({ only: ONLY })),
      [REASONS_URL]: () => json(200, list),
      [`PUT /api/v1/settings/${KEY}`]: () => {
        list = { items: FOUR.items.filter((item) => item.id !== STOCK_IDS.LOST) };
        return json(
          400,
          problem(400, 'validation', { errors: [{ field: 'value', code: 'reason_inactive' }] }),
        );
      },
    });
    renderPos(<AdditionalSettingsScreen />, { me: kyawZinMe() });
    const stock = within(await screen.findByTestId(`setting-${KEY}-row`));
    fireEvent.click(await stock.findByRole('radio', { name: 'Lost' }));
    const before = reasonReads();
    fireEvent.click(stock.getByRole('button', { name: 'Save' }));
    expect(
      await stock.findByText('This reason is turned off — choose an active one.'),
    ).toBeTruthy();
    await waitFor(() => expect(stock.queryByRole('radio', { name: 'Lost' })).toBeNull());
    expect(reasonReads()).toBeGreaterThan(before);
    expect(stock.getAllByRole('radio')).toHaveLength(3);
  });

  it('Scenario: A reason disabled meanwhile — the row keeps Damaged — customer return selected, and the message stays', async () => {
    let list = FOUR;
    routeFetch(fetchMock, {
      [SETTINGS]: json(200, listOf({ only: ONLY })),
      [REASONS_URL]: () => json(200, list),
      [`PUT /api/v1/settings/${KEY}`]: () => {
        list = { items: FOUR.items.filter((item) => item.id !== STOCK_IDS.LOST) };
        return json(
          400,
          problem(400, 'validation', { errors: [{ field: 'value', code: 'reason_inactive' }] }),
        );
      },
    });
    renderPos(<AdditionalSettingsScreen />, { me: kyawZinMe() });
    const stock = within(await screen.findByTestId(`setting-${KEY}-row`));
    fireEvent.click(await stock.findByRole('radio', { name: 'Lost' }));
    expect(unloadAsks()).toBe(true); // the edit is guarded while it is unsaved
    fireEvent.click(stock.getByRole('button', { name: 'Save' }));
    expect(
      await stock.findByText('This reason is turned off — choose an active one.'),
    ).toBeTruthy();
    await waitFor(() => expect(stock.queryByRole('radio', { name: 'Lost' })).toBeNull());
    expect(
      stock.getByRole('radio', { name: 'Damaged — customer return' }).getAttribute('aria-checked'),
    ).toBe('true');
    expect(stock.getByText('This reason is turned off — choose an active one.')).toBeTruthy();
    // The draft equals the saved value again: leaving the page does not ask "Discard changes?".
    expect(unloadAsks()).toBe(false);
  });

  it("Scenario: The manager reads it — the reason's name as text, no control, no Save", async () => {
    open(maHninMe(), { editable: false });
    const row = within(await screen.findByTestId(`setting-${KEY}-row`));
    await waitFor(() =>
      expect(row.getByTestId(`setting-${KEY}-value`).textContent).toBe('Damaged — customer return'),
    );
    expect(row.queryByRole('radio')).toBeNull();
    expect(row.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.getByTestId(`setting-${KEY}-row`).textContent).not.toContain(
      REFUND_DAMAGED_REASON_ID,
    );
  });

  it('a read-only value whose reason is not among the active ones shows a dash, never the id', async () => {
    open(maHninMe(), { editable: false, reasons: { items: REASONS.items } });
    const row = within(await screen.findByTestId(`setting-${KEY}-row`));
    await waitFor(() => expect(reasonReads()).toBeGreaterThan(0));
    await waitFor(() => expect(row.getByTestId(`setting-${KEY}-value`).textContent).toBe('—'));
  });

  it('eight reasons are a searchable combobox (AD-FORM-14)', async () => {
    const many = {
      items: Array.from({ length: 8 }, (_, index) => ({
        ...RETURNED,
        id: `0199a3f2-0000-7000-8014-0000000001${String(index).padStart(2, '0')}`,
        name_en: `Reason ${index + 1}`,
        name_mm: `အကြောင်းပြချက် ${index + 1}`,
        sort_order: index + 1,
        used_by_setting: null,
      })),
    };
    open(kyawZinMe(), { reasons: many });
    const stock = within(await screen.findByTestId(`setting-${KEY}-row`));
    expect(await stock.findByTestId(`setting-${KEY}-choices`)).toBeTruthy();
    expect(stock.queryByRole('radio')).toBeNull();
  });

  it('Myanmar: the reason names by locale', async () => {
    open(kyawZinMe(1), { locale: 'my' });
    const stock = within(await screen.findByTestId(`setting-${KEY}-row`));
    expect(await stock.findByRole('radio', { name: 'ပျက်စီး — customer ပြန်ပေး' })).toBeTruthy();
  });

  it('a failed reasons read shows the error state with Retry, not an empty list', async () => {
    let calls = 0;
    routeFetch(fetchMock, {
      [SETTINGS]: json(200, listOf({ only: ONLY })),
      [REASONS_URL]: () => {
        calls += 1;
        return calls === 1 ? json(500, problem(500, 'internal_error')) : json(200, FOUR);
      },
    });
    renderPos(<AdditionalSettingsScreen />, { me: kyawZinMe() });
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findAllByRole('radio')).toHaveLength(4);
  });
});
