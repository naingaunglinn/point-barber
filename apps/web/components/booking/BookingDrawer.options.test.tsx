// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { optionsViewSchema, serviceListItemSchema, variantCellSchema } from '@point/shared';

import { BOOKING_IDS, BOOKING_PEOPLE, SERVICES, quoteOf } from '../../test/booking-fixtures';
import { IDS, categoryOf } from '../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';
import { mockViewport } from '../../test/viewport';

// add-staff-booking task 7.4 — an OPTIONS service goes through the option picker (AD-BKG-01 5 · D-SVC-05 ·
// P2.OPT.01 / 03): Hair colour · Black · Short is 25,000 Ks for 90 min, and its variant is the item's.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/bookings',
  useSearchParams: () => new URLSearchParams(),
}));
const { BookingDrawer } = await import('./BookingDrawer');

const COLOUR = '0199a3f2-0000-7000-8007-000000000009';
const G_COLOUR = '0199a3f2-0000-7000-8012-000000000001';
const G_LENGTH = '0199a3f2-0000-7000-8012-000000000002';
const V = {
  black: '0199a3f2-0000-7000-8013-000000000001',
  brown: '0199a3f2-0000-7000-8013-000000000002',
  short: '0199a3f2-0000-7000-8013-000000000003',
  long: '0199a3f2-0000-7000-8013-000000000004',
};
const VARIANT = '0199a3f2-0000-7000-8014-000000000001';
const colour = serviceListItemSchema.parse({
  ...SERVICES[0],
  id: COLOUR,
  name_mm: 'Hair colour',
  name_en: 'Hair colour',
  pricing_mode: 2,
  duration_range: { min: 60, max: 120 },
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
const CELLS = [
  cell(VARIANT, [V.black, V.short], 'Black · Short', 25_000, 90),
  cell('0199a3f2-0000-7000-8014-000000000002', [V.black, V.long], 'Black · Long', 35_000, 120),
];

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(1280);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('add-staff-booking · booking drawer · option services', { timeout: 10_000 }, () => {
  it('Scenario: Hair colour · Black · Short — the combination, its price and duration, then the item with its variant', async () => {
    routeFetch(fetchMock, {
      [`GET /api/v1/services?branch_id=${IDS.B3}&limit=100`]: json(200, {
        items: [...SERVICES, colour],
        next_cursor: null,
      }),
      'GET /api/v1/service-categories': json(200, { items: [categoryOf()] }),
      [`GET /api/v1/services/${COLOUR}/options`]: json(200, OPTIONS),
      [`GET /api/v1/services/${COLOUR}/variants?branch_id=${IDS.B3}&location_type=1&as_of=2026-10-05`]:
        json(200, { items: CELLS }),
      'POST /api/v1/prices/quote': json(
        200,
        quoteOf([
          {
            service_id: COLOUR,
            service_variant_id: null,
            sold: true,
            reason: null,
            unit_price_amount: 25_000,
            duration_minutes: 90,
            buffer_minutes: 0,
            price_source: 1,
          },
        ]),
      ),
    });
    renderPos(<BookingDrawer onClose={vi.fn()} onSaved={vi.fn()} />, { me: BOOKING_PEOPLE.aung });
    fireEvent.click(screen.getByTestId('booking-add-service'));
    fireEvent.click(await screen.findByTestId(`booking-pick-${COLOUR}`));
    fireEvent.click(await screen.findByRole('button', { name: 'Black' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Short' }));
    expect(await screen.findByText('1 h 30 min')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect((await screen.findByTestId('booking-item-0')).textContent).toContain(
      'Hair colour · Black · Short',
    );
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([url]) => String(url) === '/api/v1/prices/quote');
      expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
        items: [{ service_id: COLOUR, service_variant_id: VARIANT }],
      });
    });
    expect(BOOKING_IDS.AUNG).toBeTruthy();
  });
});
