// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';
import {
  REPORT_PEOPLE,
  catalogueOf,
  paymentsAnswer,
  paymentsDetail,
} from '../../test/report-fixtures';
import { mockViewport } from '../../test/viewport';

// add-reports-sales task 9.6 (tests first) — the `ReportConfig` of ③ Payments & KBZPay (AD-RPT-04 row 3 · AD-RPT-03 ·
// P8-RULE-15 ③ · owner E3 · design D14): the money cards, the by-method and by-collector tables, the method /
// verified / collector filters (`verified` takes one value), the payments detail with its after-close tick, paging
// keys and sort. Monday 05/Oct/2026, B3.
const search = vi.hoisted(() => ({ current: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/reports/payments',
  useSearchParams: () => new URLSearchParams(search.current),
}));
const { ReportScreen } = await import('./ReportScreen');

const CATALOGUE = 'GET /api/v1/reports';
const PAYMENTS = 'GET /api/v1/reports/payments';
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
const tiles = () =>
  [...document.querySelectorAll('[data-slot="kpi-tile"]')].map((tile) => tile.textContent ?? '');

describe('The ③ screen', () => {
  it('Scenario: Ma Hnin opens ③ on Today — Collected 47,000, Cash 26,000, Checked 15,000, Not checked 6,000, by method and collector', async () => {
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${PAYMENTS}?${DAY}`]: json(200, paymentsAnswer()),
    });
    renderPos(<ReportScreen reportKey="payments" />, { me: REPORT_PEOPLE.hnin });
    await screen.findByTestId('report-generated');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Payments & KBZPay');
    expect(tiles()[0]).toContain('Collected');
    expect(tiles()[0]).toContain('47,000');
    expect(tiles()[1]).toContain('Cash');
    expect(tiles()[3]).toContain('Checked');
    expect(tiles()[3]).toContain('15,000');
    expect(tiles()[5]).toContain('Not checked');
    const method = within(screen.getByTestId('report-table-by_method'));
    expect(method.getByText('KBZPay')).toBeTruthy();
    const collector = within(screen.getByTestId('report-table-by_collector'));
    expect(collector.getByText('Ko Min')).toBeTruthy();
  });

  it('Scenario: Compare on — Collected shows ▲ 487.5 % with the previous 8,000', async () => {
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${PAYMENTS}?${DAY}`]: json(200, paymentsAnswer()),
      [`${PAYMENTS}?${DAY}&compare=true`]: json(200, paymentsAnswer({ compare: true })),
    });
    renderPos(<ReportScreen reportKey="payments" />, { me: REPORT_PEOPLE.hnin });
    await screen.findByTestId('report-generated');
    fireEvent.click(screen.getByTestId('report-compare'));
    const comparison = await vi.waitFor(() => {
      const found = document.querySelector('[data-slot="kpi-comparison"]');
      if (found === null) throw new Error('no comparison yet');
      return found;
    });
    expect(comparison.textContent).toContain('487.5%');
    expect(comparison.textContent).toContain('vs previous period (8,000');
  });

  it('the filters: Not checked sends verified=false (one value), a method and a collector send their ids', async () => {
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${PAYMENTS}?${DAY}`]: json(200, paymentsAnswer()),
      [`${PAYMENTS}?${DAY}&verified=true`]: json(200, paymentsAnswer()),
      [`${PAYMENTS}?${DAY}&verified=false`]: json(200, paymentsAnswer()),
      [`${PAYMENTS}?${DAY}&payment_method_id=0199a3f2-0000-7000-8009-0000000000c2&verified=false`]:
        json(200, paymentsAnswer()),
      'GET /api/v1/payment-methods': json(200, {
        items: [
          { id: '0199a3f2-0000-7000-8009-0000000000c1', name_mm: 'ငွေသား', name_en: 'Cash' },
          { id: '0199a3f2-0000-7000-8009-0000000000c2', name_mm: 'KBZPay', name_en: 'KBZPay' },
        ],
      }),
      'GET /api/v1/employees?status=1&limit=100': json(200, { items: [] }),
    });
    renderPos(<ReportScreen reportKey="payments" />, { me: REPORT_PEOPLE.hnin });
    await screen.findByTestId('report-generated');
    fireEvent.click(screen.getByTestId('report-filters'));
    const verified = await screen.findByTestId('report-filter-verified');
    fireEvent.click(within(verified).getByRole('button', { name: 'Checked' }));
    await vi.waitFor(() => expect(requests()).toContain(`${PAYMENTS}?${DAY}&verified=true`));
    fireEvent.click(within(verified).getByRole('button', { name: 'Not checked' }));
    await vi.waitFor(() => expect(requests()).toContain(`${PAYMENTS}?${DAY}&verified=false`));
    const method = await screen.findByTestId('report-filter-payment_method_id');
    fireEvent.click(await within(method).findByRole('button', { name: 'KBZPay' }));
    await vi.waitFor(() =>
      expect(requests()).toContain(
        `${PAYMENTS}?${DAY}&verified=false&payment_method_id=0199a3f2-0000-7000-8009-0000000000c2`,
      ),
    );
  });

  it('the payments detail shows the method, the verifier, a tick for "after closing", its total, and sorts by Received', async () => {
    search.current = 'detail=payments';
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${PAYMENTS}?${DAY}&detail=payments`]: json(
        200,
        paymentsAnswer({ detail: paymentsDetail() }),
      ),
      [`${PAYMENTS}?${DAY}&detail=payments&sort=-received_at`]: json(
        200,
        paymentsAnswer({ detail: paymentsDetail() }),
      ),
    });
    renderPos(<ReportScreen reportKey="payments" />, { me: REPORT_PEOPLE.hnin });
    await screen.findByText('KBZ0001234568');
    const rows = within(screen.getByTestId('report-details')).getAllByRole('row');
    const checked = rows.find((row) => row.textContent?.includes('KBZ0001234567'));
    expect(checked?.textContent).toContain('Ko Min');
    expect(checked?.querySelector('svg')).not.toBeNull();
    const open = rows.find((row) => row.textContent?.includes('KBZ0001234568'));
    expect(open?.querySelector('svg')).toBeNull();
    expect(rows.at(-1)?.textContent).toContain('21,000');
    fireEvent.click(screen.getByRole('button', { name: /Received/ }));
    await vi.waitFor(() =>
      expect(requests()).toContain(`${PAYMENTS}?${DAY}&detail=payments&sort=-received_at`),
    );
  });
});
