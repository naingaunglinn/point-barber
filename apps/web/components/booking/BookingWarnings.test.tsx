// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { WarningDto } from '@point/shared';

import { renderPos } from '../../test/pos-render';
import { BookingWarnings } from './BookingWarnings';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/settings/services/x/details',
  useSearchParams: () => new URLSearchParams(),
}));

// add-booking-config-warnings task 5.1 — spec "The screen that saved lists the booking warnings under its form":
// nothing without a booking warning; the text by `params.count`; the lines `05/Oct/2026 4:00 PM · Open booking`
// → `/bookings/<id>`; the eligibility lines with names (AD-FORM-04 · AD-FMT-02 / 03 · AD-L10N-01 · owner BW5 / BW7).
const EMPLOYEE = '0199a3f2-0000-7000-8004-000000000005';
const SERVICE = '0199a3f2-0000-7000-8005-000000000001';
const BRANCH = '0199a3f2-0000-7000-8001-0000000000b3';
const ids = (n: number) => `0199a3f2-0000-7000-8e00-${String(n).padStart(12, '0')}`;
const item = (n: number, at: string, service?: string) => ({
  booking_id: ids(n),
  employee_id: EMPLOYEE,
  branch_id: BRANCH,
  starts_at: `2026-10-05T${at}:00.000+06:30`,
  ends_at: `2026-10-05T${at}:00.000+06:30`,
  ...(service === undefined ? {} : { service_id: service }),
});
const warn = (code: string, items: readonly Record<string, unknown>[]): WarningDto => ({
  code,
  params: { count: items.length },
  items: [...items],
});
const show = (
  warnings: readonly WarningDto[],
  names?: Parameters<typeof BookingWarnings>[0]['names'],
) =>
  renderPos(
    <BookingWarnings warnings={warnings} {...(names === undefined ? {} : { names })} />,
    {},
  );

describe('BookingWarnings', () => {
  it('shows nothing without a booking warning, and ignores the warnings of other kinds', () => {
    const { container } = show([]);
    expect(container.textContent).toBe('');
    const other = show([{ code: 'not_assigned_to_branch', items: [{ employee_id: EMPLOYEE }] }]);
    expect(other.container.textContent).toBe('');
  });

  it('leaves out an entry that does not fit the item (a customer member is never accepted)', () => {
    const { container } = show([
      warn('service_inactive_with_bookings', [{ ...item(1, '09:00'), customer_name: 'Ko Phyo' }]),
    ]);
    expect(container.textContent).toBe('');
  });

  it('the text follows the count: one booking, two bookings', () => {
    show([warn('service_inactive_with_bookings', [item(1, '09:00')])]);
    expect(screen.getByRole('status').textContent).toContain(
      '1 booking still holds this service. They are kept — move or cancel them if needed.',
    );
  });

  it('Scenario: two bookings — one line each with the date, the time and Open booking to the booking', () => {
    show([warn('service_inactive_with_bookings', [item(1, '09:00'), item(2, '16:00')])]);
    const alert = screen.getByTestId('booking-warning-service_inactive_with_bookings');
    expect(alert.textContent).toContain(
      '2 bookings still hold this service. They are kept — move or cancel them if needed.',
    );
    const lines = within(alert).getAllByTestId('booking-warning-line');
    expect(lines.map((line) => line.textContent)).toStrictEqual([
      '05/Oct/2026 9:00 AM · Open booking',
      '05/Oct/2026 4:00 PM · Open booking',
    ]);
    expect(
      lines.map((line) =>
        within(line).getByRole('link', { name: 'Open booking' }).getAttribute('href'),
      ),
    ).toStrictEqual([`/bookings/${ids(1)}`, `/bookings/${ids(2)}`]);
  });

  it('the price text; and the eligibility lines name the barber and the service', () => {
    show(
      [
        warn('price_raised_with_bookings', [item(3, '16:00')]),
        warn('not_eligible_with_bookings', [item(4, '14:00', SERVICE)]),
      ],
      {
        employee: (id) => (id === EMPLOYEE ? 'Ko Min' : undefined),
        service: (id) => (id === SERVICE ? 'Haircut' : undefined),
      },
    );
    expect(screen.getByTestId('booking-warning-price_raised_with_bookings').textContent).toContain(
      'The price went up. 1 booking keeps the price it was booked at.',
    );
    const eligibility = screen.getByTestId('booking-warning-not_eligible_with_bookings');
    expect(within(eligibility).getByTestId('booking-warning-line').textContent).toBe(
      '05/Oct/2026 2:00 PM · Ko Min · Haircut · Open booking',
    );
  });
});
