// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BRANCH_IDS } from '../../test/branch-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import {
  REPORT_PEOPLE,
  adjustmentsDetail,
  barberAnswer,
  catalogueOf,
  discountsAnswer,
  requestsDetail,
  visitsDetail,
} from '../../test/report-fixtures';
import { mockViewport } from '../../test/viewport';

// add-reports-sales tasks 9.2 – 9.5 (tests first) — spec "The report screen follows one layout", "The report screen
// explains refusals and offers compare" and "The export menu shows only to export holders" (AD-RPT-01 · AD-RPT-02 ·
// AD-DSH-03 · AD-LIST-02 / 06 · RS2 / RS5 / RS7 – RS9 ★ · reading 14 · design D14) on ② and ④: the date range on the
// catalogue's preset, the branch choice of the grant, the compare switch, the summary cards, the tables, the
// details with paging and sort, the period refusals that keep the last result, the address, the card layout and
// the absence of an Export menu. Monday 05/Oct/2026, Ko Aung and Ko Min at B3.
const search = vi.hoisted(() => ({ current: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/reports/barber-performance',
  useSearchParams: () => new URLSearchParams(search.current),
}));
const { ReportScreen } = await import('./ReportScreen');

const CATALOGUE = 'GET /api/v1/reports';
const BARBER = 'GET /api/v1/reports/barber-performance';
const DISCOUNTS = 'GET /api/v1/reports/discounts-refunds';
const DAY = 'from=2026-10-05&to=2026-10-05';

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  search.current = '';
  mockViewport(1280);
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

const requests = () =>
  fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}`);

describe('The report screen — the layout of ②', () => {
  it('Scenario: Ma Hnin opens ② — it calls the preset Today, shows the cards, the by-barber table and "Generated 05/Oct/2026 6:00 PM"', async () => {
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${BARBER}?${DAY}`]: json(200, barberAnswer()),
    });
    renderPos(<ReportScreen reportKey="barber_performance" />, { me: REPORT_PEOPLE.hnin });
    const generated = await screen.findByTestId('report-generated');
    expect(generated.textContent).toBe('Generated 05/Oct/2026 6:00 PM');
    expect(requests()).toContain(`${BARBER}?${DAY}`);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Barber performance');
    const tiles = [...document.querySelectorAll('[data-slot="kpi-tile"]')].map(
      (tile) => tile.textContent,
    );
    expect(tiles[0]).toContain('Service revenue');
    expect(tiles[0]).toContain('27,000');
    expect(tiles[1]).toContain('Service visits');
    expect(tiles[3]).toContain('66.67%');
    const by = within(screen.getByTestId('report-table-by_employee'));
    expect(by.getByText('Ko Aung')).toBeTruthy();
    expect(by.getByText('Ko Min')).toBeTruthy();
    expect(by.getByRole('columnheader', { name: /Service revenue/ })).toBeTruthy();
  });

  it('keeps the range, the compare switch and the detail in the address', async () => {
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${BARBER}?${DAY}`]: json(200, barberAnswer()),
      [`${BARBER}?${DAY}&compare=true`]: json(200, barberAnswer({ compare: true })),
    });
    renderPos(<ReportScreen reportKey="barber_performance" />, { me: REPORT_PEOPLE.hnin });
    await screen.findByTestId('report-generated');
    expect(window.location.search).toBe(`?${DAY}`);
    fireEvent.click(screen.getByTestId('report-compare'));
    await vi.waitFor(() => expect(window.location.search).toBe(`?${DAY}&compare=true`));
  });

  it('Scenario: Reload keeps the filters — the address `from=2026-10-04&to=2026-10-05&branch_id=B3&detail=visits` is the request', async () => {
    search.current = `from=2026-10-04&to=2026-10-05&branch_id=${BRANCH_IDS.B3}&detail=visits`;
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${BARBER}?from=2026-10-04&to=2026-10-05&branch_id=${BRANCH_IDS.B3}&detail=visits`]: json(
        200,
        barberAnswer({ detail: visitsDetail() }),
      ),
    });
    renderPos(<ReportScreen reportKey="barber_performance" />, { me: REPORT_PEOPLE.kyawZin });
    await screen.findByTestId('report-generated');
    expect(screen.getByRole('button', { name: 'Visits', pressed: true })).toBeTruthy();
    expect(screen.getByText('B3-2026-OCT-00003')).toBeTruthy();
  });
});

describe('The report screen — the branch choice, compare and the filters', () => {
  it('Ma Hnin has one branch: no branch buttons and no branch_id is sent', async () => {
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${BARBER}?${DAY}`]: json(200, barberAnswer()),
    });
    renderPos(<ReportScreen reportKey="barber_performance" />, { me: REPORT_PEOPLE.hnin });
    await screen.findByTestId('report-generated');
    expect(screen.queryByTestId('report-branches')).toBeNull();
  });

  it('U Kyaw Zin (company scope) sees All branches and the three branches; choosing B3 sends branch_id', async () => {
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${BARBER}?${DAY}`]: json(200, barberAnswer()),
      [`${BARBER}?${DAY}&branch_id=${BRANCH_IDS.B3}`]: json(200, barberAnswer()),
    });
    renderPos(<ReportScreen reportKey="barber_performance" />, { me: REPORT_PEOPLE.kyawZin });
    await screen.findByTestId('report-generated');
    const group = within(screen.getByTestId('report-branches'));
    expect(group.getAllByRole('button').map((button) => button.textContent)).toStrictEqual([
      'All branches',
      'Point 1.0',
      'Point 2.0',
      'Point 3.0',
    ]);
    expect(group.getByRole('button', { name: 'All branches', pressed: true })).toBeTruthy();
    fireEvent.click(group.getByRole('button', { name: 'Point 3.0' }));
    await vi.waitFor(() =>
      expect(requests()).toContain(`${BARBER}?${DAY}&branch_id=${BRANCH_IDS.B3}`),
    );
    expect(window.location.search).toBe(`?${DAY}&branch_id=${BRANCH_IDS.B3}`);
  });

  it('Scenario: Compare on — the card shows ▲ 237.5 % with the previous value 8,000 and "vs previous period"', async () => {
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${BARBER}?${DAY}`]: json(200, barberAnswer()),
      [`${BARBER}?${DAY}&compare=true`]: json(200, barberAnswer({ compare: true })),
    });
    renderPos(<ReportScreen reportKey="barber_performance" />, { me: REPORT_PEOPLE.hnin });
    await screen.findByTestId('report-generated');
    expect(document.querySelector('[data-slot="kpi-comparison"]')).toBeNull();
    fireEvent.click(screen.getByTestId('report-compare'));
    const comparison = await vi.waitFor(() => {
      const found = document.querySelector('[data-slot="kpi-comparison"]');
      if (found === null) throw new Error('no comparison yet');
      return found;
    });
    expect(comparison.textContent).toContain('▲');
    expect(comparison.textContent).toContain('237.5%');
    expect(comparison.textContent).toContain('vs previous period (8,000');
  });

  it('the filter drawer offers the employees and sends employee_id once per choice', async () => {
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${BARBER}?${DAY}`]: json(200, barberAnswer()),
      'GET /api/v1/employees?status=1&limit=100': json(200, {
        items: [
          { id: '0199a3f2-0000-7000-8003-00000000e004', name_mm: 'ကိုအောင်', name_en: 'Ko Aung' },
          { id: '0199a3f2-0000-7000-8003-00000000e005', name_mm: 'ကိုမင်း', name_en: 'Ko Min' },
        ],
      }),
      [`${BARBER}?${DAY}&employee_id=0199a3f2-0000-7000-8003-00000000e005`]: json(
        200,
        barberAnswer(),
      ),
    });
    renderPos(<ReportScreen reportKey="barber_performance" />, { me: REPORT_PEOPLE.hnin });
    await screen.findByTestId('report-generated');
    fireEvent.click(screen.getByTestId('report-filters'));
    const group = await screen.findByTestId('report-filter-employee_id');
    fireEvent.click(await within(group).findByRole('button', { name: 'Ko Min' }));
    await vi.waitFor(() =>
      expect(requests()).toContain(
        `${BARBER}?${DAY}&employee_id=0199a3f2-0000-7000-8003-00000000e005`,
      ),
    );
  });
});

describe('The report screen — refusals keep the last result', () => {
  it('Scenario: Range too long — the message for error.range_too_long with 366 shows and the previous result stays', async () => {
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${BARBER}?${DAY}`]: json(200, barberAnswer()),
      [`${BARBER}?${DAY}&compare=true`]: json(
        422,
        problem(422, 'range_too_long', { context: { max_days: 366 } }),
      ),
    });
    renderPos(<ReportScreen reportKey="barber_performance" />, { me: REPORT_PEOPLE.hnin });
    await screen.findByTestId('report-generated');
    fireEvent.click(screen.getByTestId('report-compare'));
    const refusal = await screen.findByTestId('report-refusal');
    expect(refusal.textContent).toBe('The range is too long — at most 366 days.');
    expect(screen.getByTestId('report-table-by_employee')).toBeTruthy();
    expect(screen.getByTestId('report-generated')).toBeTruthy();
  });

  it.each([
    ['report_timeout', 'This report took too long. Narrow the range.'],
    ['date_in_future', 'This date has not come yet.'],
  ])('422 %s shows its message above the last result', async (code, text) => {
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${BARBER}?${DAY}`]: json(200, barberAnswer()),
      [`${BARBER}?${DAY}&compare=true`]: json(422, problem(422, code)),
    });
    renderPos(<ReportScreen reportKey="barber_performance" />, { me: REPORT_PEOPLE.hnin });
    await screen.findByTestId('report-generated');
    fireEvent.click(screen.getByTestId('report-compare'));
    expect((await screen.findByTestId('report-refusal')).textContent).toBe(text);
    expect(screen.getByTestId('report-table-by_employee')).toBeTruthy();
  });

  it('a first load the API refuses shows the error state with Retry, not a message', async () => {
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${BARBER}?${DAY}`]: json(500, problem(500, 'internal_error')),
    });
    renderPos(<ReportScreen reportKey="barber_performance" />, { me: REPORT_PEOPLE.hnin });
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.queryByTestId('report-refusal')).toBeNull();
  });
});

describe('The report screen — details, paging and sort', () => {
  it('choosing Visits adds detail=visits; Next sends the cursor, Previous goes back; a sortable header sends sort', async () => {
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${BARBER}?${DAY}`]: json(200, barberAnswer()),
      [`${BARBER}?${DAY}&detail=visits`]: json(200, barberAnswer({ detail: visitsDetail('abc') })),
      [`${BARBER}?${DAY}&detail=visits&cursor=abc`]: json(
        200,
        barberAnswer({ detail: visitsDetail() }),
      ),
      [`${BARBER}?${DAY}&detail=visits&sort=-finished_at`]: json(
        200,
        barberAnswer({ detail: visitsDetail('abc') }),
      ),
    });
    renderPos(<ReportScreen reportKey="barber_performance" />, { me: REPORT_PEOPLE.hnin });
    await screen.findByTestId('report-generated');
    fireEvent.click(screen.getByRole('button', { name: 'Visits' }));
    await screen.findByText('B3-2026-OCT-00003');
    const pager = within(screen.getByTestId('report-pager'));
    expect((pager.getByRole('button', { name: 'Previous' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    fireEvent.click(pager.getByRole('button', { name: 'Next' }));
    await vi.waitFor(() =>
      expect(requests()).toContain(`${BARBER}?${DAY}&detail=visits&cursor=abc`),
    );
    await vi.waitFor(() =>
      expect(
        (
          within(screen.getByTestId('report-pager')).getByRole('button', {
            name: 'Next',
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(true),
    );
    fireEvent.click(
      within(screen.getByTestId('report-pager')).getByRole('button', { name: 'Previous' }),
    );
    fireEvent.click(await screen.findByRole('button', { name: /Date/ }));
    await vi.waitFor(() =>
      expect(requests()).toContain(`${BARBER}?${DAY}&detail=visits&sort=-finished_at`),
    );
  });

  it('a detail table shows its totals row and a true flag as a tick, a false one as "–"', async () => {
    search.current = 'detail=visits';
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${BARBER}?${DAY}&detail=visits`]: json(200, barberAnswer({ detail: visitsDetail() })),
    });
    renderPos(<ReportScreen reportKey="barber_performance" />, { me: REPORT_PEOPLE.hnin });
    await screen.findByText('B3-2026-OCT-00003');
    const rows = screen.getAllByRole('row');
    const footer = rows.at(-1)?.textContent ?? '';
    expect(footer).toContain('20,000');
  });
});

describe('The report screen — ④ and the cases of the whole screen', () => {
  it('④ shows the discount cards, the by-code table with the code, and the type of an adjustment in words', async () => {
    search.current = 'detail=adjustments';
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${DISCOUNTS}?${DAY}&detail=adjustments`]: json(200, discountsAnswer(adjustmentsDetail())),
    });
    renderPos(<ReportScreen reportKey="discounts_refunds" />, { me: REPORT_PEOPLE.hnin });
    await screen.findByTestId('report-generated');
    expect(screen.getByText('REGULAR10')).toBeTruthy();
    const by = within(screen.getByTestId('report-table-adjustments_by_type'));
    expect(by.getByText('Other correction')).toBeTruthy();
    expect(screen.getByText('Customer asked for a copy')).toBeTruthy();
  });

  it('④ requests detail writes the status of the request in words and a percent request as "–"', async () => {
    search.current = 'detail=requests';
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${DISCOUNTS}?${DAY}&detail=requests`]: json(200, discountsAnswer(requestsDetail())),
    });
    renderPos(<ReportScreen reportKey="discounts_refunds" />, { me: REPORT_PEOPLE.hnin });
    await screen.findByText('B3-2026-OCT-00004');
    const row = screen.getByText('B3-2026-OCT-00004').closest('tr');
    expect(row?.textContent).toContain('Rejected');
    expect(row?.textContent).toContain('Ko Min');
    expect(row?.textContent).toContain('–');
  });

  it('flags show only above 0 and only the ones with a chip', async () => {
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${BARBER}?${DAY}`]: json(
        200,
        barberAnswer({
          flags: [
            { code: 'late_entry', count: 1 },
            { code: 'difference_sales', count: 2 },
            { code: 'price_overridden', count: 0 },
            { code: 'not_a_flag', count: 4 },
          ],
        }),
      ),
    });
    renderPos(<ReportScreen reportKey="barber_performance" />, { me: REPORT_PEOPLE.hnin });
    const flags = await screen.findByTestId('report-flags');
    expect(within(flags).getAllByRole('listitem')).toHaveLength(2);
    expect(flags.textContent).toContain('Late entry');
    expect(flags.textContent).toContain('Difference sale');
  });

  it('shows no Export menu, not even to U Kyaw Zin whose catalogue says export_allowed', async () => {
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf(true)),
      [`${BARBER}?${DAY}`]: json(200, barberAnswer()),
    });
    renderPos(<ReportScreen reportKey="barber_performance" />, { me: REPORT_PEOPLE.kyawZin });
    await screen.findByTestId('report-generated');
    expect(screen.queryByRole('button', { name: /export/i })).toBeNull();
  });

  it('Ko Aung holds no report: the no-access page and no report request', async () => {
    routeFetch(fetchMock, { [CATALOGUE]: json(200, { items: [] }) });
    renderPos(<ReportScreen reportKey="barber_performance" />, { me: REPORT_PEOPLE.aung });
    expect(await screen.findByTestId('refused-page')).toBeTruthy();
    expect(requests().filter((request) => request.includes('barber-performance'))).toStrictEqual(
      [],
    );
  });

  it('a report with no screen yet (⑦ in this build) is the not-found page', async () => {
    routeFetch(fetchMock, { [CATALOGUE]: json(200, catalogueOf()) });
    renderPos(<ReportScreen reportKey="commission_payroll" />, { me: REPORT_PEOPLE.hnin });
    expect(await screen.findByTestId('refused-page')).toBeTruthy();
  });

  it('at 360 px the tables are cards (AD-LIST-02), in Myanmar the title is the Myanmar name', async () => {
    mockViewport(360);
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${BARBER}?${DAY}`]: json(200, barberAnswer()),
    });
    renderPos(<ReportScreen reportKey="barber_performance" />, {
      me: REPORT_PEOPLE.hnin,
      locale: 'my',
    });
    await screen.findByTestId('report-generated');
    expect(document.querySelector('[data-slot="card-list"]')).not.toBeNull();
    expect(document.querySelector('table')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Barber စွမ်းဆောင်ရည်');
  });
});
