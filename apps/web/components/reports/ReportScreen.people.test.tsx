// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FIXTURE_IDS } from '@point/shared/testing';

import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';
import {
  REPORT_PEOPLE,
  attendanceAnswer,
  catalogueOf,
  commissionAnswer,
  exceptionsDetail,
  monthsDetail,
  receivablesDetail,
} from '../../test/report-fixtures';
import { mockViewport } from '../../test/viewport';

// add-reports-operations tasks 7.1 and 7.2 (tests first) — spec "The four report screens show their own members"
// (AD-RPT-01 · AD-RPT-03 · AD-RPT-04 rows 7 and 8 · AD-LIST-02 / 06 · RS7 ★ · design D9) on the report screen of
// add-reports-sales: ⑦ with a row per employee and month, the "Provisional" badge and "—" for the pay a provisional
// month does not have, the receivables table and the employee filter; ⑧ with the per-employee month table, leave
// by type, the exceptions with their types and statuses in words, and no compare switch. Monday 05/Oct/2026.
const search = vi.hoisted(() => ({ current: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/reports/commission-payroll',
  useSearchParams: () => new URLSearchParams(search.current),
}));
const { ReportScreen } = await import('./ReportScreen');

const CATALOGUE = 'GET /api/v1/reports';
const PAYROLL = 'GET /api/v1/reports/commission-payroll';
const ATTENDANCE = 'GET /api/v1/reports/attendance-leave';
const DAY = 'from=2026-10-05&to=2026-10-05';
const SEP_OCT = 'from=2026-09-01&to=2026-10-05';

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
const tiles = () =>
  [...document.querySelectorAll('[data-slot="kpi-tile"]')].map((tile) => tile.textContent ?? '');
const rowOf = (container: HTMLElement, text: string) =>
  within(container)
    .getAllByRole('row')
    .find((row) => row.textContent?.includes(text));

describe('add-reports-operations · The ⑦ screen', () => {
  const figure = (cell: HTMLElement, key: string) =>
    within(cell).getByTestId(`pivot-figure-${key}`).textContent ?? '';
  const person = (name: string) =>
    screen
      .getAllByTestId('pivot-row')
      .find((row) => row.textContent?.includes(name)) as HTMLElement;

  it('Scenario: U Kyaw Zin opens ⑦ for September – October — Ko Aung is one row, September net 340,000, October the Provisional badge and "—" for gross and net', async () => {
    search.current = 'from=2026-09-01&to=2026-10-05';
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf(false, true)),
      [`${PAYROLL}?${SEP_OCT}`]: json(200, commissionAnswer()),
    });
    renderPos(<ReportScreen reportKey="commission_payroll" />, { me: REPORT_PEOPLE.kyawZin });
    await screen.findByTestId('report-generated');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Commission & payroll');
    expect(tiles()[0]).toContain('Commissionable sales');
    expect(tiles()[0]).toContain('400,000');
    // One column per month of the range, newest first; only October is provisional.
    const headers = within(screen.getByTestId('report-pivot')).getAllByRole('columnheader');
    expect(headers.map((header) => header.textContent)).toStrictEqual([
      'Employee',
      'Oct/2026Provisional',
      'Sep/2026',
    ]);
    expect(within(headers[1] as HTMLElement).getByTestId('provisional-badge')).toBeTruthy();
    expect(screen.getAllByTestId('provisional-badge')).toHaveLength(1);
    // Ko Aung's September and October are two cells of one row.
    expect(screen.getAllByTestId('pivot-row')).toHaveLength(2);
    const aung = person('Ko Aung');
    const sep = within(aung).getByTestId('pivot-cell-2026-09');
    expect(figure(sep, 'run_status')).toContain('Finalized');
    expect(figure(sep, 'commissionable')).toContain('400,000');
    expect(figure(sep, 'commission')).toContain('60,000');
    expect(figure(sep, 'basic')).toContain('300,000');
    expect(figure(sep, 'gross')).toContain('360,000');
    expect(figure(sep, 'deduction')).toContain('20,000');
    expect(figure(sep, 'net')).toContain('340,000');
    const oct = within(aung).getByTestId('pivot-cell-2026-10');
    expect(figure(oct, 'commissionable')).toContain('24,000');
    expect(figure(oct, 'commission')).toContain('3,600');
    // Pay a provisional month does not have yet is "—", never 0.
    for (const key of ['run_status', 'basic', 'gross', 'deduction', 'net', 'paid_at']) {
      expect(figure(oct, key)).toContain('—');
      expect(figure(oct, key)).not.toContain('0');
    }
    const min = person('Ko Min');
    expect(figure(within(min).getByTestId('pivot-cell-2026-09'), 'net')).toContain('250,000');
    expect(figure(within(min).getByTestId('pivot-cell-2026-10'), 'commission')).toContain('1,650');
    expect(screen.getByTestId('report-note-provisional_months').textContent).toBe(
      'Payroll for this month is not finalized yet. Figures may change.',
    );
    expect(screen.queryByTestId('report-pager')).toBeNull();
  });

  it('shows no badge and no note when every month is final, and "—" for a month without a row', async () => {
    search.current = 'from=2026-09-01&to=2026-10-05';
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf(false, true)),
      [`${PAYROLL}?${SEP_OCT}`]: json(200, commissionAnswer({ provisional: false })),
    });
    renderPos(<ReportScreen reportKey="commission_payroll" />, { me: REPORT_PEOPLE.kyawZin });
    await screen.findByTestId('report-generated');
    expect(screen.queryByTestId('provisional-badge')).toBeNull();
    expect(screen.queryByTestId('report-note-provisional_months')).toBeNull();
    expect(within(person('Ko Aung')).getByTestId('pivot-cell-2026-10').textContent).toBe('—');
  });

  it('follows every page before it draws, so a figure on a later page is not shown as missing', async () => {
    search.current = 'from=2026-09-01&to=2026-10-05';
    const all = monthsDetail();
    const first = { ...all, rows: all.rows.slice(0, 3), next_cursor: 'c2' };
    const second = { ...all, rows: all.rows.slice(3), next_cursor: null };
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf(false, true)),
      [`${PAYROLL}?${SEP_OCT}`]: json(200, commissionAnswer({ detail: first })),
      [`${PAYROLL}?${SEP_OCT}&limit=100&cursor=c2`]: json(
        200,
        commissionAnswer({ detail: second }),
      ),
    });
    renderPos(<ReportScreen reportKey="commission_payroll" />, { me: REPORT_PEOPLE.kyawZin });
    await screen.findByTestId('report-generated');
    await vi.waitFor(() => expect(screen.getAllByTestId('pivot-row')).toHaveLength(2));
    expect(figure(within(person('Ko Min')).getByTestId('pivot-cell-2026-09'), 'net')).toContain(
      '250,000',
    );
    expect(screen.queryByTestId('report-pager')).toBeNull();
  });

  it('has no compare switch; the employee filter sends employee_id and is called Employee', async () => {
    const aung = FIXTURE_IDS.employees.E004;
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf(false, true)),
      [`${PAYROLL}?from=2026-10-01&to=2026-10-05`]: json(200, commissionAnswer()),
      [`${PAYROLL}?from=2026-10-01&to=2026-10-05&employee_id=${aung}`]: json(
        200,
        commissionAnswer(),
      ),
      'GET /api/v1/employees?status=1&limit=100': json(200, {
        items: [{ id: aung, name_mm: 'ကိုအောင်', name_en: 'Ko Aung' }],
      }),
    });
    renderPos(<ReportScreen reportKey="commission_payroll" />, { me: REPORT_PEOPLE.kyawZin });
    await screen.findByTestId('report-generated');
    expect(screen.queryByTestId('report-compare')).toBeNull();
    expect(
      within(screen.getByTestId('report-details')).queryAllByRole('button', { name: /Net/ }),
    ).toHaveLength(0);
    fireEvent.click(screen.getByTestId('report-filters'));
    const group = await screen.findByTestId('report-filter-employee_id');
    expect(within(group).getByText('Employee')).toBeTruthy();
    fireEvent.click(await within(group).findByRole('button', { name: 'Ko Aung' }));
    await vi.waitFor(() =>
      expect(requests()).toContain(`${PAYROLL}?from=2026-10-01&to=2026-10-05&employee_id=${aung}`),
    );
  });

  it('Scenario: the receivables tab lists R1 (advance, balance 30,000) and R2 (loan) in words', async () => {
    search.current = 'detail=receivables';
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf(false, true)),
      [`${PAYROLL}?from=2026-10-01&to=2026-10-05&detail=receivables`]: json(
        200,
        commissionAnswer({ detail: receivablesDetail(), provisional: false }),
      ),
    });
    renderPos(<ReportScreen reportKey="commission_payroll" />, { me: REPORT_PEOPLE.kyawZin });
    await screen.findByTestId('report-generated');
    const table = screen.getByTestId('report-details');
    expect(rowOf(table, 'Salary advance')?.textContent).toContain('30,000');
    expect(rowOf(table, 'Staff loan')?.textContent).toContain('20,000');
    expect(within(table).getByRole('button', { name: 'Advances and loans' })).toBeTruthy();
  });

  it('the Advances and loans tab asks the API for detail=receivables', async () => {
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf(false, true)),
      [`${PAYROLL}?from=2026-10-01&to=2026-10-05`]: json(
        200,
        commissionAnswer({ detail: monthsDetail() }),
      ),
      [`${PAYROLL}?from=2026-10-01&to=2026-10-05&detail=receivables`]: json(
        200,
        commissionAnswer({ detail: receivablesDetail() }),
      ),
    });
    renderPos(<ReportScreen reportKey="commission_payroll" />, { me: REPORT_PEOPLE.kyawZin });
    await screen.findByTestId('report-generated');
    fireEvent.click(screen.getByRole('button', { name: 'Advances and loans' }));
    await vi.waitFor(() =>
      expect(requests()).toContain(`${PAYROLL}?from=2026-10-01&to=2026-10-05&detail=receivables`),
    );
  });

  it('at 360 px in Myanmar the screen is cards, the title is the Myanmar name and the badge is Myanmar', async () => {
    mockViewport(360);
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf(false, true)),
      [`${PAYROLL}?from=2026-10-01&to=2026-10-05`]: json(200, commissionAnswer()),
    });
    renderPos(<ReportScreen reportKey="commission_payroll" />, {
      me: REPORT_PEOPLE.kyawZin,
      locale: 'my',
    });
    await screen.findByTestId('report-generated');
    // Below 768 px an employee is a card with one block per month, not a table.
    expect(document.querySelector('table')).toBeNull();
    expect(screen.getAllByTestId('pivot-row')).toHaveLength(2);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('ကော်မရှင် နဲ့ လစာ');
    expect(screen.getAllByTestId('provisional-badge')[0]?.textContent).toBe(
      'ခန့်မှန်း (မပိတ်ရသေး)',
    );
  });
});

describe('add-reports-operations · The ⑧ screen', () => {
  it('Scenario: Ma Hnin opens ⑧ — late 2 / 27 minutes, absent 1 day, 4 open, leave 1.5 days; Ko Min and Ko Aung by month', async () => {
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${ATTENDANCE}?${DAY}`]: json(200, attendanceAnswer()),
    });
    renderPos(<ReportScreen reportKey="attendance_leave" />, { me: REPORT_PEOPLE.hnin });
    await screen.findByTestId('report-generated');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Attendance & leave');
    expect(tiles()[0]).toContain('Late');
    expect(tiles()[0]).toContain('2');
    expect(tiles()[1]).toContain('27');
    expect(tiles().find((text) => text.startsWith('Leave days'))).toContain('1.5');
    expect(tiles().find((text) => text.startsWith('Open exceptions'))).toContain('4');
    const months = screen.getByTestId('report-table-by_employee_month');
    expect(rowOf(months, 'Ko Min')?.textContent).toContain('15');
    expect(rowOf(months, 'Ko Aung')?.textContent).toContain('12');
    expect(rowOf(months, 'Ko Min')?.textContent).toContain('2026-10');
  });

  it('shows the leave by type with the type names in the language of the screen', async () => {
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${ATTENDANCE}?${DAY}`]: json(200, attendanceAnswer()),
    });
    renderPos(<ReportScreen reportKey="attendance_leave" />, { me: REPORT_PEOPLE.hnin });
    await screen.findByTestId('report-generated');
    const leave = screen.getByTestId('report-table-leave_by_type');
    expect(rowOf(leave, 'Paid leave')?.textContent).toContain('1.5');
    expect(rowOf(leave, 'Sick leave')?.textContent).toContain('1');
    expect(within(leave).getByText('Leave type')).toBeTruthy();
  });

  it('the exceptions detail writes the type and the status in words and has no sort and no compare', async () => {
    search.current = 'detail=exceptions';
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${ATTENDANCE}?${DAY}&detail=exceptions`]: json(
        200,
        attendanceAnswer({ detail: exceptionsDetail() }),
      ),
    });
    renderPos(<ReportScreen reportKey="attendance_leave" />, { me: REPORT_PEOPLE.hnin });
    await screen.findByTestId('report-generated');
    expect(screen.queryByTestId('report-compare')).toBeNull();
    const detail = screen.getByTestId('report-details');
    const late = rowOf(detail, '15') as HTMLElement;
    expect(late.textContent).toContain('Late');
    expect(late.textContent).toContain('Open');
    const absent = rowOf(detail, 'Sick') as HTMLElement;
    expect(absent.textContent).toContain('Absent');
    expect(absent.textContent).toContain('Excused');
    expect(absent.textContent).toContain('Ko Aung');
    expect(absent.textContent).toContain('—');
    expect(within(detail).queryAllByRole('button', { name: /Minutes|Date/ })).toHaveLength(0);
  });

  it('the employee filter sends employee_id and offers no other filter', async () => {
    const min = FIXTURE_IDS.employees.E005;
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${ATTENDANCE}?${DAY}`]: json(200, attendanceAnswer()),
      [`${ATTENDANCE}?${DAY}&employee_id=${min}`]: json(200, attendanceAnswer()),
      'GET /api/v1/employees?status=1&limit=100': json(200, {
        items: [{ id: min, name_mm: 'ကိုမင်း', name_en: 'Ko Min' }],
      }),
    });
    renderPos(<ReportScreen reportKey="attendance_leave" />, { me: REPORT_PEOPLE.hnin });
    await screen.findByTestId('report-generated');
    fireEvent.click(screen.getByTestId('report-filters'));
    const group = await screen.findByTestId('report-filter-employee_id');
    expect(within(screen.getByTestId('report-filter-drawer')).getAllByRole('group')).toHaveLength(
      1,
    );
    fireEvent.click(await within(group).findByRole('button', { name: 'Ko Min' }));
    await vi.waitFor(() => expect(requests()).toContain(`${ATTENDANCE}?${DAY}&employee_id=${min}`));
  });

  it('in Myanmar the exception type and status are Myanmar words', async () => {
    search.current = 'detail=exceptions';
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${ATTENDANCE}?${DAY}&detail=exceptions`]: json(
        200,
        attendanceAnswer({ detail: exceptionsDetail() }),
      ),
    });
    renderPos(<ReportScreen reportKey="attendance_leave" />, {
      me: REPORT_PEOPLE.hnin,
      locale: 'my',
    });
    await screen.findByTestId('report-generated');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('အလုပ်ဆင်း နဲ့ ခွင့်');
    const text = screen.getByTestId('report-details').textContent ?? '';
    expect(text).toContain('နောက်ကျ');
    expect(text).toContain('ပျက်');
    expect(text).toContain('ခွင့်လွှတ်ပြီး');
  });
});
