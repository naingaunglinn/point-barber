// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MeResponse } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import {
  GRID_B2_TODAY,
  GRID_B3_PLAIN,
  GRID_B3_TODAY,
  GRID_B3_TOMORROW,
  HAIRCUT,
  KO_AUNG,
  PICKABLE_B3,
  PRICE_PEOPLE,
} from '../../test/price-fixtures';
import { renderPos, routeFetch, type Route } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import { PricesPanel } from './PricesPanel';

// add-service-prices tasks 8.2 – 8.6 and 9.1 – 9.9 — the price page of Haircut at B3 on Monday 05/Oct/2026
// (the render clock reads 10:42 AM): the current grid beside the scheduled one, "Change prices", the barber
// rows, the two confirmations, copy, withdraw, the history drawer and the server errors (services-pricing spec
// "The price page shows …", "Changing prices edits a whole grid …", "A simple service shows a barber price
// row …", "Copy and withdraw are offered …").
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/settings/prices/x',
  useSearchParams: () => new URLSearchParams(),
}));

const { branches, services, employees } = FIXTURE_IDS;
const SERVICE = `/api/v1/services/${services.HAIRCUT}`;
const grid = (branch: string, asOf?: string) =>
  `GET ${SERVICE}/prices?branch_id=${branch}&location_type=1${asOf === undefined ? '' : `&as_of=${asOf}`}`;
const pickable = (date: string) =>
  `GET /api/v1/employees/pickable?branch_id=${branches.B3}&date=${date}`;
const PUT = `PUT ${SERVICE}/prices`;
const COPY = `POST ${SERVICE}/prices/copy`;
const WITHDRAW = `POST ${SERVICE}/prices/withdraw`;

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  window.localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const routes = (extra: Record<string, Route> = {}): Record<string, Route> => ({
  [`GET ${SERVICE}`]: json(200, HAIRCUT),
  [grid(branches.B3)]: json(200, GRID_B3_TODAY),
  [grid(branches.B3, '2026-10-06')]: json(200, GRID_B3_TOMORROW),
  [grid(branches.B2)]: json(200, GRID_B2_TODAY),
  [grid(branches.B1)]: json(200, { ...GRID_B2_TODAY, branch_id: branches.B1 }),
  [pickable('2026-10-05')]: json(200, { items: PICKABLE_B3 }),
  [pickable('2026-10-06')]: json(200, { items: PICKABLE_B3 }),
  ...extra,
});
const show = (me: MeResponse, extra: Record<string, Route> = {}) => {
  routeFetch(fetchMock, routes(extra));
  return renderPos(<PricesPanel serviceId={services.HAIRCUT} />, { me, branchId: branches.B3 });
};
const sent = (method: string, suffix: string) =>
  fetchMock.mock.calls
    .filter(([url, init]) => String(url).endsWith(suffix) && init?.method === method)
    .map(([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>);
const openCopyMenu = (trigger: HTMLElement) =>
  fireEvent.pointerDown(trigger, { button: 0, pointerType: 'mouse' });
const button = (name: string) => screen.getByRole('button', { name });
const opened = async () => {
  fireEvent.click(await screen.findByTestId('prices-change'));
  return screen.findByTestId('price-edit');
};
const shopField = () => screen.getByRole('textbox', { name: 'Shop' }) as HTMLInputElement;
const barberField = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement;

describe('Scenario: Current and scheduled side by side (task 8.3)', () => {
  it('shows the current grid from 01/Sep/2026 and the grid from 06/Oct/2026 beside it, Ko Aung in both', async () => {
    show(PRICE_PEOPLE.hnin);
    const current = await screen.findByTestId('price-grid-current');
    expect(within(current).getByText('From 01/Sep/2026')).toBeTruthy();
    expect(within(current).getByText('8,000 Ks')).toBeTruthy();
    expect(within(current).getByText('10,000 Ks')).toBeTruthy();
    expect(within(current).getByText('Ko Aung')).toBeTruthy();
    const next = screen.getByTestId('price-grid-2026-10-06');
    expect(within(next).getByText('From 06/Oct/2026')).toBeTruthy();
    expect(within(next).getByText('9,000 Ks')).toBeTruthy();
    expect(within(next).getByText('10,000 Ks')).toBeTruthy();
  });

  it('Scenario: Read-only for a viewer — no Change prices, no Copy from branch…, no Withdraw', async () => {
    show(PRICE_PEOPLE.hnin);
    await screen.findByTestId('price-grid-current');
    expect(screen.queryByTestId('prices-change')).toBeNull();
    expect(screen.queryByText('Copy from branch…')).toBeNull();
    expect(screen.queryByTestId('withdraw-2026-10-06')).toBeNull();
  });

  it('Withdraw is on the scheduled grid only, for a price.delete holder', async () => {
    show(PRICE_PEOPLE.kyawZin);
    await screen.findByTestId('price-grid-current');
    expect(screen.getByTestId('withdraw-2026-10-06')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Withdraw' })).toHaveLength(1);
  });

  it('Scenario: The Home tab — the Haircut cell shows the inherited shop price and no barber row', async () => {
    const home = {
      ...GRID_B3_PLAIN,
      location_type: 2,
      cells: [{ price_amount: 8000, duration_minutes: null, inherited_from_branch: true }],
    };
    show(PRICE_PEOPLE.hnin, {
      [`GET ${SERVICE}/prices?branch_id=${branches.B3}&location_type=2`]: json(200, home),
    });
    await screen.findByTestId('price-grid-current');
    fireEvent.click(screen.getByRole('radio', { name: 'Home' }));
    expect(await screen.findByText('Uses shop price · 8,000 Ks')).toBeTruthy();
    expect(screen.queryByText('Ko Aung')).toBeNull();
  });

  it('Scenario: Ko Zaw sees Point 1.0 only; the page asks the grid of that branch', async () => {
    routeFetch(fetchMock, routes());
    renderPos(<PricesPanel serviceId={services.HAIRCUT} />, {
      me: PRICE_PEOPLE.zaw,
      branchId: branches.B1,
    });
    expect(await screen.findByTestId('prices-branch')).toBeTruthy();
    expect(screen.queryAllByRole('radio', { name: /Point/ })).toHaveLength(0);
  });
});

describe('Scenario: Schedule tomorrow’s price (tasks 9.1 · 9.2)', () => {
  it('opens on 06/Oct/2026 with the grid of that date and five barber rows, Ko Aung holding 10,000', async () => {
    show(PRICE_PEOPLE.kyawZin);
    await opened();
    expect(
      (screen.getByRole('textbox', { name: 'Change prices from' }) as HTMLInputElement).value,
    ).toBe('06/Oct/2026');
    await waitFor(() => expect(shopField().value).toBe('9,000'));
    expect(screen.getAllByRole('rowheader').map((th) => th.textContent)).toEqual([
      'U Kyaw Zin',
      'Ma Hnin',
      'Ko Aung',
      'Ko Min',
      'Ma Thida',
    ]);
    expect(barberField('Ko Aung').value).toBe('10,000');
    expect(barberField('Ko Min').placeholder).toBe('9,000 Ks');
  });

  it('Scenario: Give Ko Min his own price — one PUT with the branch cell, Ko Aung’s 10,000 and Ko Min’s 9,000', async () => {
    show(PRICE_PEOPLE.kyawZin, { [PUT]: json(200, { ...GRID_B3_TODAY, warnings: [] }) });
    await opened();
    await waitFor(() => expect(shopField().value).toBe('9,000'));
    fireEvent.change(barberField('Ko Min'), { target: { value: '9000' } });
    fireEvent.click(screen.getByTestId('price-save'));
    await waitFor(() => expect(sent('PUT', '/prices')).toHaveLength(1));
    expect(sent('PUT', '/prices')[0]).toEqual({
      branch_id: branches.B3,
      location_type: 1,
      effective_from: '2026-10-06',
      cells: [
        { price_amount: 9000, duration_minutes: null },
        { employee_id: KO_AUNG, price_amount: 10000, duration_minutes: null },
        { employee_id: employees.E005, price_amount: 9000, duration_minutes: null },
      ],
    });
  });

  it('Scenario: Schedule tomorrow’s price — "9,000" over a tomorrow grid of 8,000 sends the changed cell', async () => {
    show(PRICE_PEOPLE.kyawZin, {
      [grid(branches.B3, '2026-10-06')]: json(200, {
        ...GRID_B3_TOMORROW,
        cells: GRID_B3_TODAY.cells,
      }),
      [PUT]: json(200, { ...GRID_B3_TODAY, warnings: [] }),
    });
    await opened();
    await waitFor(() => expect(shopField().value).toBe('8,000'));
    fireEvent.change(shopField(), { target: { value: '9000' } });
    fireEvent.click(screen.getByTestId('price-save'));
    await waitFor(() => expect(sent('PUT', '/prices')).toHaveLength(1));
    expect((sent('PUT', '/prices')[0]?.cells as unknown[])[0]).toEqual({
      price_amount: 9000,
      duration_minutes: null,
    });
  });

  it('a barber row of an employee the picker no longer lists is not sent', async () => {
    const gone = employees.E006;
    show(PRICE_PEOPLE.kyawZin, {
      [grid(branches.B3, '2026-10-06')]: json(200, {
        ...GRID_B3_TOMORROW,
        cells: [
          ...GRID_B3_TOMORROW.cells,
          { employee_id: gone, price_amount: 7000, duration_minutes: null },
        ],
      }),
      [PUT]: json(200, { ...GRID_B3_TODAY, warnings: [] }),
    });
    await opened();
    await waitFor(() => expect(shopField().value).toBe('9,000'));
    fireEvent.change(shopField(), { target: { value: '9500' } });
    fireEvent.click(screen.getByTestId('price-save'));
    await waitFor(() => expect(sent('PUT', '/prices')).toHaveLength(1));
    const cells = sent('PUT', '/prices')[0]?.cells as { employee_id?: string }[];
    expect(cells.map((cell) => cell.employee_id)).toEqual([undefined, KO_AUNG]);
  });

  it('the first-use tip shows three steps once and is remembered per user', async () => {
    show(PRICE_PEOPLE.kyawZin);
    await opened();
    expect(within(screen.getByTestId('prices-tip')).getAllByRole('listitem')).toHaveLength(3);
    fireEvent.click(screen.getByTestId('prices-tip-dismiss'));
    expect(screen.queryByTestId('prices-tip')).toBeNull();
    expect(window.localStorage.getItem('tip.prices.0199a3f2-0000-7000-8002-00000000e004')).toBe(
      '1',
    );
  });

  it('shows the tip again when the storage is blocked, without failing', async () => {
    const blocked = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    try {
      show(PRICE_PEOPLE.kyawZin);
      await opened();
      expect(screen.getByTestId('prices-tip')).toBeTruthy();
    } finally {
      blocked.mockRestore();
    }
  });
});

describe('Scenario: Stopping a sale asks first (task 9.8 · owner SP6 = C)', () => {
  async function emptyHaircut() {
    show(PRICE_PEOPLE.kyawZin, { [PUT]: json(200, { ...GRID_B3_TODAY, warnings: [] }) });
    await opened();
    await waitFor(() => expect(shopField().value).toBe('9,000'));
    fireEvent.change(shopField(), { target: { value: '' } });
    fireEvent.click(screen.getByTestId('price-save'));
    return screen.findByTestId('stop-items');
  }

  it('lists "Haircut not sold at Point 3.0 from 06/Oct/2026" and sends nothing yet', async () => {
    const items = await emptyHaircut();
    expect(within(items).getByText('Haircut not sold at Point 3.0 from 06/Oct/2026')).toBeTruthy();
    expect(screen.getByRole('alertdialog', { name: 'Stop selling from 06/Oct/2026' })).toBeTruthy();
    expect(sent('PUT', '/prices')).toHaveLength(0);
  });

  it('Go back sends nothing and keeps the emptied cell; the confirm button sends one PUT with the branch cell null', async () => {
    await emptyHaircut();
    fireEvent.click(button('Go back'));
    expect(sent('PUT', '/prices')).toHaveLength(0);
    expect(shopField().value).toBe('');
    fireEvent.click(screen.getByTestId('price-save'));
    await screen.findByTestId('stop-items');
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent('PUT', '/prices')).toHaveLength(1));
    expect(sent('PUT', '/prices')[0]).toMatchObject({
      effective_from: '2026-10-06',
      cells: [
        { price_amount: null, duration_minutes: null },
        { employee_id: KO_AUNG, price_amount: 10000 },
      ],
    });
  });

  it('Scenario: A barber row does not ask — Ko Aung’s row emptied is sent at once', async () => {
    show(PRICE_PEOPLE.kyawZin, { [PUT]: json(200, { ...GRID_B3_TODAY, warnings: [] }) });
    await opened();
    await waitFor(() => expect(barberField('Ko Aung').value).toBe('10,000'));
    fireEvent.change(barberField('Ko Aung'), { target: { value: '' } });
    fireEvent.click(screen.getByTestId('price-save'));
    await waitFor(() => expect(sent('PUT', '/prices')).toHaveLength(1));
    expect(screen.queryByTestId('stop-items')).toBeNull();
    expect(sent('PUT', '/prices')[0]?.cells).toEqual([
      { price_amount: 9000, duration_minutes: null },
    ]);
  });
});

describe('Scenario: Copy from branch (task 9.7 · owner SP1 = C)', () => {
  const copied = {
    ...GRID_B3_TODAY,
    scheduled: [
      { effective_from: '2026-10-06', cells: [{ price_amount: 7000, duration_minutes: null }] },
    ],
    warnings: [],
  };

  it('Scenario: Copy from B2 — the confirmation names Ko Aung 10,000 Ks; Go back sends nothing; confirm sends one copy', async () => {
    show(PRICE_PEOPLE.kyawZin, { [COPY]: json(200, copied) });
    await opened();
    await waitFor(() => expect(shopField().value).toBe('9,000'));
    openCopyMenu(await screen.findByRole('button', { name: 'Copy from branch…' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Point 2.0' }));
    const items = await screen.findByTestId('copy-items');
    expect(
      within(items)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Ko Aung 10,000 Ks']);
    expect(screen.getByRole('alertdialog', { name: 'Copy prices from Point 2.0' })).toBeTruthy();
    expect(screen.getByText('These prices at Point 3.0 stop from 06/Oct/2026:')).toBeTruthy();
    fireEvent.click(button('Go back'));
    expect(sent('POST', '/prices/copy')).toHaveLength(0);
    expect(shopField().value).toBe('9,000');
    openCopyMenu(screen.getByRole('button', { name: 'Copy from branch…' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Point 2.0' }));
    await screen.findByTestId('copy-items');
    fireEvent.click(button('Copy prices'));
    await waitFor(() => expect(sent('POST', '/prices/copy')).toHaveLength(1));
    expect(sent('POST', '/prices/copy')[0]).toEqual({
      from_branch_id: branches.B2,
      to_branch_id: branches.B3,
      location_type: 1,
      effective_from: '2026-10-06',
    });
  });

  it('Scenario: Branches offered for copy — Ma Hnin with price.update for B3 only is offered none', async () => {
    show(PRICE_PEOPLE.hninUpdate);
    await opened();
    await waitFor(() => expect(shopField().value).toBe('9,000'));
    expect(screen.queryByRole('button', { name: 'Copy from branch…' })).toBeNull();
  });

  it('a copy that ends nothing is sent at once, and the warning names the skipped barber', async () => {
    const warned = {
      ...copied,
      warnings: [{ code: 'not_assigned_to_branch', items: [{ employee_id: KO_AUNG }] }],
    };
    show(PRICE_PEOPLE.kyawZin, {
      [grid(branches.B2)]: json(200, { ...GRID_B2_TODAY, cells: GRID_B3_TODAY.cells }),
      [COPY]: json(200, warned),
    });
    await opened();
    await waitFor(() => expect(shopField().value).toBe('9,000'));
    openCopyMenu(await screen.findByRole('button', { name: 'Copy from branch…' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Point 2.0' }));
    await waitFor(() => expect(sent('POST', '/prices/copy')).toHaveLength(1));
    expect(screen.queryByTestId('copy-items')).toBeNull();
    const warnings = await screen.findByTestId('price-warnings');
    expect(
      within(warnings).getByText('This person is not assigned to this branch on this date.'),
    ).toBeTruthy();
    expect(within(warnings).getByText('Ko Aung')).toBeTruthy();
  });
});

describe('Scenario: Withdraw asks first (task 9.5)', () => {
  it('names the start date and the 9,000 Ks that starts on it; the confirm button sends the withdraw', async () => {
    show(PRICE_PEOPLE.kyawZin, { [WITHDRAW]: json(200, GRID_B3_PLAIN) });
    fireEvent.click(await screen.findByTestId('withdraw-2026-10-06'));
    const items = await screen.findByTestId('withdraw-items');
    expect(
      within(items)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Haircut 9,000 Ks']);
    expect(
      screen.getByRole('alertdialog', { name: 'Withdraw prices from 06/Oct/2026' }),
    ).toBeTruthy();
    expect(sent('POST', '/prices/withdraw')).toHaveLength(0);
    fireEvent.click(button('Withdraw prices'));
    await waitFor(() => expect(sent('POST', '/prices/withdraw')).toHaveLength(1));
    expect(sent('POST', '/prices/withdraw')[0]).toEqual({
      branch_id: branches.B3,
      location_type: 1,
      effective_from: '2026-10-06',
    });
  });
});

describe('Scenario: Server errors (task 9.3 · AD-FORM-02 / 04)', () => {
  it('Scenario: A collision while saving — 409 price_overlap keeps the typed cells and shows the message', async () => {
    show(PRICE_PEOPLE.kyawZin, { [PUT]: json(409, problem(409, 'price_overlap')) });
    await opened();
    await waitFor(() => expect(shopField().value).toBe('9,000'));
    fireEvent.change(shopField(), { target: { value: '9500' } });
    fireEvent.click(screen.getByTestId('price-save'));
    const alert = await screen.findByTestId('price-alert');
    expect(alert.textContent).toContain(
      'Another price change was saved at the same time. Reload and try again.',
    );
    expect(shopField().value).toBe('9,500');
  });

  it('a field error is shown under its cell, not in the alert', async () => {
    show(PRICE_PEOPLE.kyawZin, {
      [PUT]: json(
        400,
        problem(400, 'validation', {
          errors: [{ field: 'cells[1].price_amount', code: 'not_assigned_to_branch' }],
        }),
      ),
    });
    await opened();
    await waitFor(() => expect(barberField('Ko Min').value).toBe(''));
    fireEvent.change(barberField('Ko Min'), { target: { value: '9000' } });
    fireEvent.click(screen.getByTestId('price-save'));
    await waitFor(() =>
      expect(
        screen.getByText('This person is not assigned to this branch on this date.'),
      ).toBeTruthy(),
    );
    expect(screen.queryByTestId('price-alert')).toBeNull();
  });
});

describe('Scenario: History drawer (task 8.5)', () => {
  it('lists 9,000 Ks from 06/Oct/2026 marked withdrawn and 8,000 Ks from 01/Sep/2026', async () => {
    const row = (
      id: string,
      amount: number,
      from: string,
      to: string | null,
      archived: string | null,
    ) => ({
      id,
      branch_id: branches.B3,
      service_variant_id: null,
      location_type: 1,
      employee_id: null,
      price_amount: amount,
      duration_minutes: null,
      effective_from: from,
      effective_to: to,
      created_at: '2026-10-05T09:00:00+06:30',
      archived_at: archived,
    });
    show(PRICE_PEOPLE.hnin, {
      [`GET ${SERVICE}/prices/history?branch_id=${branches.B3}&location_type=1&limit=25`]: json(
        200,
        {
          items: [
            row(
              '0199a3f2-0000-7000-8000-000000000001',
              9000,
              '2026-10-06',
              null,
              '2026-10-05T10:30:00+06:30',
            ),
            row('0199a3f2-0000-7000-8000-000000000002', 8000, '2026-09-01', null, null),
          ],
          next_cursor: null,
          total: null,
        },
      ),
    });
    const current = await screen.findByTestId('price-grid-current');
    fireEvent.click(within(current).getByText('8,000 Ks'));
    const list = await screen.findByTestId('price-history');
    const lines = within(list)
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(lines).toEqual(['9,000 KsFrom 06/Oct/2026Withdrawn', '8,000 KsFrom 01/Sep/2026']);
  });
});

describe('States (task 8.6 · AD-STATE-01 / 03)', () => {
  it('an error on the grid shows the error state with Retry', async () => {
    show(PRICE_PEOPLE.hnin, { [grid(branches.B3)]: json(500, problem(500, 'internal_error')) });
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
  });
});

// add-booking-config-warnings task 5.4 — the save and the copy show `price_raised_with_bookings` under the copy's own
// warnings; a save without bookings shows only the toast (spec "A price save without bookings" · AD-SVC-04 · D-BKG-19).
describe('Booking warnings after a price write (add-booking-config-warnings task 5.4)', () => {
  const BOOKING = '0199a3f2-0000-7000-8e00-000000000004';
  const raised = {
    code: 'price_raised_with_bookings',
    params: { count: 1 },
    items: [
      {
        booking_id: BOOKING,
        employee_id: employees.E005,
        branch_id: branches.B3,
        starts_at: '2026-10-05T16:00:00.000+06:30',
        ends_at: '2026-10-05T16:45:00.000+06:30',
      },
    ],
  };
  const change = async (extra: Record<string, Route>) => {
    show(PRICE_PEOPLE.kyawZin, extra);
    await opened();
    await waitFor(() => expect(shopField().value).toBe('9,000'));
    fireEvent.change(shopField(), { target: { value: '9500' } });
    fireEvent.click(screen.getByTestId('price-save'));
    await waitFor(() => expect(sent('PUT', '/prices')).toHaveLength(1));
  };

  it('Scenario: a rise that reaches a booking — the alert names the booking with Open booking', async () => {
    await change({ [PUT]: json(200, { ...GRID_B3_TODAY, warnings: [raised] }) });
    const alert = await screen.findByTestId('booking-warning-price_raised_with_bookings');
    expect(alert.textContent).toContain(
      'The price went up. 1 booking keeps the price it was booked at.',
    );
    expect(within(alert).getByTestId('booking-warning-line').textContent).toBe(
      '05/Oct/2026 4:00 PM · Open booking',
    );
    expect(within(alert).getByRole('link', { name: 'Open booking' }).getAttribute('href')).toBe(
      `/bookings/${BOOKING}`,
    );
  });

  it('Scenario: a save without bookings shows only the toast — no alert', async () => {
    await change({ [PUT]: json(200, { ...GRID_B3_TODAY, warnings: [] }) });
    await waitFor(() => expect(screen.queryByTestId('price-save')).toBeNull());
    expect(screen.queryByTestId('booking-warnings')).toBeNull();
    expect(screen.queryByTestId('price-warnings')).toBeNull();
  });

  it('a copy shows its own skip warning first and the booking warning under it', async () => {
    show(PRICE_PEOPLE.kyawZin, {
      [grid(branches.B2)]: json(200, { ...GRID_B2_TODAY, cells: GRID_B3_TODAY.cells }),
      [COPY]: json(200, {
        ...GRID_B3_TODAY,
        warnings: [{ code: 'not_assigned_to_branch', items: [{ employee_id: KO_AUNG }] }, raised],
      }),
    });
    await opened();
    await waitFor(() => expect(shopField().value).toBe('9,000'));
    openCopyMenu(await screen.findByRole('button', { name: 'Copy from branch…' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Point 2.0' }));
    await waitFor(() => expect(sent('POST', '/prices/copy')).toHaveLength(1));
    const own = await screen.findByTestId('price-warnings');
    const booking = await screen.findByTestId('booking-warnings');
    expect(own.textContent).not.toContain('The price went up');
    expect(own.compareDocumentPosition(booking) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
