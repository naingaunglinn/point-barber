// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  VisitStatus,
  optionsViewSchema,
  serviceListItemSchema,
  variantCellSchema,
} from '@point/shared';

import {
  IDS,
  categoryOf,
  lineOf,
  methodOf,
  saleOf,
  serviceOf,
  visitOf,
} from '../../../../../test/pos-fixtures';
import { type Route, renderPos, routeFetch } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';
import { mockViewport } from '../../../../../test/viewport';

// add-option-services group 7 on the screens of a sale — visits spec "The service picker opens the option
// picker for an option service", "The option of a line is changed on the open sale and re-priced" and
// "\"Change option\" is offered on an option line of an open sale" (AD-POS-04 · AD-POS-05 · P2.OPT.01 / 03 ·
// P4.SAL.04 / 05): Hair colour at B3 for Ko Aung on 05/Oct/2026.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => `/sales/x`,
  useSearchParams: () => new URLSearchParams(),
}));
const { SaleScreen } = await import('./sale-screen');

const COLOUR = '0199a3f2-0000-7000-8007-000000000009';
const G_COLOUR = '0199a3f2-0000-7000-8012-000000000001';
const G_LENGTH = '0199a3f2-0000-7000-8012-000000000002';
const V = {
  black: '0199a3f2-0000-7000-8013-000000000001',
  brown: '0199a3f2-0000-7000-8013-000000000002',
  short: '0199a3f2-0000-7000-8013-000000000003',
  medium: '0199a3f2-0000-7000-8013-000000000004',
  long: '0199a3f2-0000-7000-8013-000000000005',
};
const CELL = {
  blackShort: '0199a3f2-0000-7000-8014-000000000001',
  blackLong: '0199a3f2-0000-7000-8014-000000000002',
  brownShort: '0199a3f2-0000-7000-8014-000000000003',
  brownMedium: '0199a3f2-0000-7000-8014-000000000004',
};
const OPTION_LINE = '0199a3f2-0000-7000-8008-0000000000a1';

const hairColour = serviceListItemSchema.parse({
  ...serviceOf(COLOUR, 'Hair colour', 3),
  id: COLOUR,
  pricing_mode: 2,
  duration_range: { min: 90, max: 90 },
});
const group = (id: string, name: string, values: [string, string][], sort: number) => ({
  id,
  name_mm: name,
  name_en: name,
  sort_order: sort,
  values: values.map(([vid, vname], index) => ({
    id: vid,
    name_mm: vname,
    name_en: vname,
    sort_order: index + 1,
  })),
});
const OPTIONS = optionsViewSchema.parse({
  groups: [
    group(
      G_COLOUR,
      'Colour',
      [
        [V.black, 'Black'],
        [V.brown, 'Brown'],
      ],
      1,
    ),
    group(
      G_LENGTH,
      'Length',
      [
        [V.short, 'Short'],
        [V.medium, 'Medium'],
        [V.long, 'Long'],
      ],
      2,
    ),
  ],
  variants: [],
});
const cell = (id: string, valueIds: string[], label: string, price: number, minutes: number) =>
  variantCellSchema.parse({
    id,
    value_ids: valueIds,
    label_mm: label,
    label_en: label,
    price_amount: price,
    duration_minutes: minutes,
    sold: true,
  });
// Brown · Long is not sold at B3.
const CELLS = [
  cell(CELL.blackShort, [V.black, V.short], 'Black · Short', 25_000, 90),
  cell(CELL.blackLong, [V.black, V.long], 'Black · Long', 35_000, 120),
  cell(CELL.brownShort, [V.brown, V.short], 'Brown · Short', 25_000, 90),
  cell(CELL.brownMedium, [V.brown, V.medium], 'Brown · Medium', 30_000, 105),
];

const colourLine = (variant: string, label: string, price: number) =>
  lineOf({
    id: OPTION_LINE,
    sort_order: 2,
    service_id: COLOUR,
    service_variant_id: variant,
    description_mm: label,
    description_en: label,
    list_price_amount: price,
    unit_price_amount: price,
    line_total_amount: price,
  });
const saleWith = (variant: string, label: string, price: number) =>
  saleOf({
    items: [colourLine(variant, label, price)],
    subtotal_amount: price,
    total_amount: price,
    remaining_amount: price,
  });

const SALE = `GET /api/v1/sales/${IDS.SALE}`;
const VISIT = `GET /api/v1/visits/${IDS.VISIT}`;
const ITEMS = `POST /api/v1/sales/${IDS.SALE}/items`;
const ITEM = `PATCH /api/v1/sales/${IDS.SALE}/items/${OPTION_LINE}`;
const BASE: Record<string, Route> = {
  [`GET /api/v1/services?branch_id=${IDS.B3}&limit=100`]: json(200, {
    items: [serviceOf(IDS.HAIRCUT, 'Haircut', 1), serviceOf(IDS.SHAVE, 'Shave', 2), hairColour],
    next_cursor: null,
    total: null,
  }),
  'GET /api/v1/service-categories': json(200, { items: [categoryOf()] }),
  'GET /api/v1/payment-methods': json(200, { items: [methodOf('CASH')] }),
  'POST /api/v1/prices/quote': json(200, { items: [], subtotal_amount: 0, complete: true }),
  [`GET /api/v1/services/${COLOUR}/options`]: json(200, OPTIONS),
  [`GET /api/v1/services/${COLOUR}/variants?branch_id=${IDS.B3}&location_type=1&as_of=2026-10-05`]:
    json(200, { items: CELLS }),
};

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(360);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const bodyOf = (method: string, path: string) => {
  const call = fetchMock.mock.calls.find(
    ([url, init]) => init?.method === method && String(url) === `/api/v1${path}`,
  );
  return call === undefined ? undefined : (JSON.parse(String(call[1]?.body)) as unknown);
};
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe(
  'add-option-services · the service picker and the option picker (7.1 / 7.2)',
  { timeout: 20_000 },
  () => {
    it('Scenario: Hair colour at B3 — the row shows 1 h 30 min and no price; tapping it opens the chips Black and Brown', async () => {
      routeFetch(fetchMock, {
        ...BASE,
        [SALE]: json(200, saleOf()),
        [VISIT]: json(200, visitOf()),
      });
      renderPos(<SaleScreen id={IDS.SALE} />);
      fireEvent.click(await screen.findByTestId('add-service'));
      const row = await screen.findByTestId(`pick-${COLOUR}`);
      expect(row.textContent).toBe('Hair colour1 h 30 min');
      // The quote asks for the simple services only: an option service has no price of its own.
      await waitFor(() => expect(bodyOf('POST', '/prices/quote')).toBeDefined());
      expect(JSON.stringify(bodyOf('POST', '/prices/quote'))).not.toContain(COLOUR);
      fireEvent.click(row);
      expect(await screen.findByRole('button', { name: 'Black' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Brown' })).toBeTruthy();
    });

    it('Scenario: Only sold combinations — Brown shows Short and Medium, not Long', async () => {
      routeFetch(fetchMock, {
        ...BASE,
        [SALE]: json(200, saleOf()),
        [VISIT]: json(200, visitOf()),
      });
      renderPos(<SaleScreen id={IDS.SALE} />);
      fireEvent.click(await screen.findByTestId('add-service'));
      fireEvent.click(await screen.findByTestId(`pick-${COLOUR}`));
      fireEvent.click(await screen.findByRole('button', { name: 'Brown' }));
      expect(screen.getByRole('button', { name: 'Short' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Medium' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Long' })).toBeNull();
    });

    it('Scenario: Price before Add — Black · Short shows 25,000 Ks and 1 h 30 min; Add sends service_variant_id and the line shows the answer', async () => {
      routeFetch(fetchMock, {
        ...BASE,
        [SALE]: json(200, saleOf({ items: [] })),
        [VISIT]: json(200, visitOf()),
        [ITEMS]: json(200, saleWith(CELL.blackShort, 'Hair colour · Black · Short', 25_000)),
      });
      renderPos(<SaleScreen id={IDS.SALE} />);
      fireEvent.click(await screen.findByTestId('add-service'));
      fireEvent.click(await screen.findByTestId(`pick-${COLOUR}`));
      fireEvent.click(await screen.findByRole('button', { name: 'Black' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Short' }));
      expect(screen.getByText('25,000 Ks')).toBeTruthy();
      expect(screen.getAllByText('1 h 30 min').length).toBeGreaterThan(0);
      press('Add');
      const lines = await screen.findByTestId('sale-lines');
      await waitFor(() =>
        expect(within(lines).getByText('Hair colour · Black · Short')).toBeTruthy(),
      );
      expect(bodyOf('POST', `/sales/${IDS.SALE}/items`)).toStrictEqual({
        line_type: 1,
        service_id: COLOUR,
        service_variant_id: CELL.blackShort,
      });
    });

    it('on a COMPLETED visit "Why was this added?" comes first and its text goes with the line as added_reason', async () => {
      routeFetch(fetchMock, {
        ...BASE,
        [SALE]: json(200, saleOf({ items: [] })),
        [VISIT]: json(
          200,
          visitOf({ status: VisitStatus.COMPLETED, completed_at: '2026-10-05T10:40:00+06:30' }),
        ),
        [ITEMS]: json(200, saleWith(CELL.blackShort, 'Hair colour · Black · Short', 25_000)),
      });
      renderPos(<SaleScreen id={IDS.SALE} />);
      fireEvent.click(await screen.findByTestId('add-service'));
      fireEvent.click(await screen.findByTestId(`pick-${COLOUR}`));
      const dialog = await screen.findByRole('alertdialog');
      expect(dialog.textContent).toContain('Why was this added?');
      fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Forgot to add' } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Black' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Short' }));
      press('Add');
      await waitFor(() => expect(bodyOf('POST', `/sales/${IDS.SALE}/items`)).toBeDefined());
      expect(bodyOf('POST', `/sales/${IDS.SALE}/items`)).toStrictEqual({
        line_type: 1,
        service_id: COLOUR,
        service_variant_id: CELL.blackShort,
        added_reason: 'Forgot to add',
      });
    });
  },
);

describe('add-option-services · "Change option" (7.3)', () => {
  const short = saleWith(CELL.blackShort, 'Hair colour · Black · Short', 25_000);

  it('Scenario: Changing the length — Black · Long sends PATCH; after the answer the line reads Black · Long with 35,000 Ks', async () => {
    routeFetch(fetchMock, {
      ...BASE,
      [SALE]: json(200, short),
      [VISIT]: json(200, visitOf()),
      [ITEM]: json(200, saleWith(CELL.blackLong, 'Hair colour · Black · Long', 35_000)),
    });
    renderPos(<SaleScreen id={IDS.SALE} />);
    const lines = await screen.findByTestId('sale-lines');
    expect(within(lines).getByText('Hair colour · Black · Short')).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: 'Change option Hair colour · Black · Short' }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Black' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Long' }));
    expect(screen.getByText('35,000 Ks')).toBeTruthy();
    press('Change');
    await waitFor(() => expect(within(lines).getByText('Hair colour · Black · Long')).toBeTruthy());
    expect(bodyOf('PATCH', `/sales/${IDS.SALE}/items/${OPTION_LINE}`)).toStrictEqual({
      service_variant_id: CELL.blackLong,
    });
    expect(within(lines).getByText('35,000 Ks')).toBeTruthy();
    expect(within(lines).queryByText('Hair colour · Black · Short')).toBeNull();
  });

  it('Scenario: No action on a simple line — only the Hair colour line has "Change option"', async () => {
    const both = saleOf({
      items: [lineOf(), colourLine(CELL.blackShort, 'Hair colour · Black · Short', 25_000)],
      subtotal_amount: 35_000,
      total_amount: 35_000,
      remaining_amount: 35_000,
    });
    routeFetch(fetchMock, { ...BASE, [SALE]: json(200, both), [VISIT]: json(200, visitOf()) });
    renderPos(<SaleScreen id={IDS.SALE} />);
    await screen.findByTestId('sale-lines');
    expect(screen.getAllByTestId('option-change')).toHaveLength(1);
  });

  it('no action while the sale is not editable (no edit_lines)', async () => {
    const readOnly = saleOf({
      ...short,
      actions: { ...short.actions, edit_lines: false, mark_incomplete: false },
    });
    routeFetch(fetchMock, { ...BASE, [SALE]: json(200, readOnly), [VISIT]: json(200, visitOf()) });
    renderPos(<SaleScreen id={IDS.SALE} />);
    await screen.findByTestId('sale-lines');
    expect(screen.queryByTestId('option-change')).toBeNull();
  });

  it('Scenario: A combination not sold here — the refusal reads above the lines and the line stays Black · Short at 25,000', async () => {
    routeFetch(fetchMock, {
      ...BASE,
      [SALE]: json(200, short),
      [VISIT]: json(200, visitOf()),
      [ITEM]: json(422, problem(422, 'not_sold_here')),
    });
    renderPos(<SaleScreen id={IDS.SALE} />);
    const lines = await screen.findByTestId('sale-lines');
    fireEvent.click(
      screen.getByRole('button', { name: 'Change option Hair colour · Black · Short' }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Black' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Long' }));
    press('Change');
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(within(lines).getByText('Hair colour · Black · Short')).toBeTruthy();
    expect(within(lines).getByText('25,000 Ks')).toBeTruthy();
  });
});
