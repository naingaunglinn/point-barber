// @vitest-environment jsdom
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';
import { REPORT_PEOPLE, catalogueOf } from '../../test/report-fixtures';
import { mockViewport } from '../../test/viewport';

import { ReportsCatalogue } from './ReportsCatalogue';

// add-reports-sales task 9.1 (tests first) — spec "Reports appear in the navigation for holders of a report"
// (AD-NAV-02 · AD-RPT-04 · RS1 ★): /reports lists the reports the caller holds as cards in AD-RPT-04 order with their
// names and one-line descriptions, each opening its path — only those with a screen in this build; a Barber, who
// holds none, gets the no-access page.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/reports',
  useSearchParams: () => new URLSearchParams(''),
}));

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  mockViewport(1280);
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('The reports page', () => {
  it('Scenario: Manager’s reports page — the cards of the reports with a screen, in order, each opening its path', async () => {
    routeFetch(fetchMock, { 'GET /api/v1/reports': json(200, catalogueOf()) });
    renderPos(<ReportsCatalogue />, { me: REPORT_PEOPLE.hnin });
    const page = await screen.findByTestId('reports-catalogue');
    const links = within(page).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toStrictEqual([
      'Barber performanceVisits, revenue and phone capture per barber',
      'Payments & KBZPayMoney by method and collector; KBZPay checked and not checked',
      'Discounts & refundsCode use, discount requests, refunds and corrections',
      'Attendance & leaveLate, absent and early leave by employee; leave by type',
      'Bookings & customersOnline and staff bookings, cancellations, no-shows; new and returning customers',
      'StockLevels, low and negative stock, movements, purchases, transfers, write-offs',
    ]);
    expect(links.map((link) => link.getAttribute('href'))).toStrictEqual([
      '/reports/barber-performance',
      '/reports/payments',
      '/reports/discounts-refunds',
      '/reports/attendance-leave',
      '/reports/bookings-customers',
      '/reports/stock',
    ]);
  });

  it('Scenario: Admin’s reports page also holds ⑦ Commission & payroll, after ④ and before ⑧', async () => {
    routeFetch(fetchMock, { 'GET /api/v1/reports': json(200, catalogueOf(false, true)) });
    renderPos(<ReportsCatalogue />, { me: REPORT_PEOPLE.kyawZin });
    const page = await screen.findByTestId('reports-catalogue');
    const hrefs = within(page)
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'));
    expect(hrefs.indexOf('/reports/commission-payroll')).toBe(
      hrefs.indexOf('/reports/discounts-refunds') + 1,
    );
    expect(hrefs.indexOf('/reports/attendance-leave')).toBe(
      hrefs.indexOf('/reports/commission-payroll') + 1,
    );
  });

  it('the names and descriptions follow the language', async () => {
    routeFetch(fetchMock, { 'GET /api/v1/reports': json(200, catalogueOf()) });
    renderPos(<ReportsCatalogue />, { me: REPORT_PEOPLE.hnin, locale: 'my' });
    const card = await screen.findByTestId('report-card-barber_performance');
    expect(card.textContent).toContain('Barber စွမ်းဆောင်ရည်');
  });

  it('Scenario: Barber has no Reports item — an empty catalogue shows the no-access page', async () => {
    routeFetch(fetchMock, { 'GET /api/v1/reports': json(200, { items: [] }) });
    renderPos(<ReportsCatalogue />, { me: REPORT_PEOPLE.aung });
    expect(await screen.findByTestId('refused-page')).toBeTruthy();
    expect(screen.queryByTestId('reports-catalogue')).toBeNull();
  });
});
