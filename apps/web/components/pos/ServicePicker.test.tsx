// @vitest-environment jsdom
import {
  type QuoteItemDto,
  type ServiceCategoryDto,
  type ServiceListItemDto,
  ServicePricingMode,
  ServiceStatus,
} from '@point/shared';
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { renderStaff } from '../../test/render';
import { ServicePicker } from './ServicePicker';

// add-walkin-visit-checkout task 11.4 (presentational part) — services-pricing spec "Services sold at B3"
// (AD-POS-05 · P2.SVC.01 · P2.PRC.06): search and categories, no "Frequent here"; rows with duration and
// the quote price for the performer on the visit date.
const CAT: ServiceCategoryDto = {
  id: '00000000-0000-4000-8000-000000000ca1',
  name_mm: 'ဝန်ဆောင်မှုများ',
  name_en: 'Services',
  sort_order: 1,
  status: ServiceStatus.ACTIVE,
  archived_at: null,
  updated_at: '2026-10-05T10:00:00+06:30',
};
const service = (
  n: number,
  name_en: string,
  name_mm: string,
  min: number,
  mode: number = ServicePricingMode.SIMPLE,
) =>
  ({
    id: `00000000-0000-4000-8000-00000000000${n}`,
    category_id: CAT.id,
    name_mm,
    name_en,
    pricing_mode: mode,
    buffer_minutes: 0,
    status: ServiceStatus.ACTIVE,
    show_on_website: true,
    sort_order: n,
    branch_ids: [],
    duration_range: { min, max: min },
    archived_at: null,
    updated_at: '2026-10-05T10:00:00+06:30',
  }) as ServiceListItemDto;
const SERVICES = [
  service(1, 'Haircut', 'ဆံပင်ညှပ်', 30),
  service(2, 'Shave', 'မုတ်ဆိတ်ရိတ်', 15),
  service(3, 'Hair wash', 'ခေါင်းလျှော်', 10),
  service(4, 'Colour', 'ဆံပင်ဆိုး', 60, ServicePricingMode.OPTIONS),
];
const quoted = (s: ServiceListItemDto, price: number): QuoteItemDto =>
  ({
    service_id: s.id,
    service_variant_id: null,
    sold: true,
    reason: null,
    unit_price_amount: price,
    duration_minutes: s.duration_range.min,
    buffer_minutes: 0,
  }) as QuoteItemDto;
const QUOTE = [quoted(SERVICES[0]!, 8000), quoted(SERVICES[1]!, 3000), quoted(SERVICES[2]!, 2000)];

const onPickOption = vi.fn();
function picker(extra: Partial<Parameters<typeof ServicePicker>[0]> = {}) {
  const onPick = vi.fn();
  onPickOption.mockReset();
  renderStaff(
    <ServicePicker
      open
      onOpenChange={() => {}}
      services={SERVICES}
      categories={[CAT]}
      quote={QUOTE}
      pending={false}
      onPick={onPick}
      onPickOption={onPickOption}
      {...extra}
    />,
  );
  return onPick;
}

describe('ServicePicker (task 11.4)', () => {
  it('Scenario: Services sold at B3 — Haircut (30 min · 8,000 Ks), Shave, Hair wash under "Services"', () => {
    picker();
    const group = screen.getByRole('region', { name: 'Services' });
    const rows = within(group)
      .getAllByRole('button')
      .map((row) => row.textContent);
    expect(rows).toStrictEqual([
      'Haircut30 min · 8,000 Ks',
      'Shave15 min · 3,000 Ks',
      'Hair wash10 min · 2,000 Ks',
      'Colour1 h',
    ]);
    expect(screen.queryByText(/Frequent/)).toBeNull();
  });

  it('add-service-catalogue task 7.4 — a service with no price at the sale’s branch is not offered', () => {
    const B3 = '0199a3f2-0000-7000-8001-0000000000b3';
    const kids = { ...service(5, 'Kids haircut', 'ကလေးဆံပင်ညှပ်', 20), unpriced_branch_ids: [B3] };
    picker({ services: [...SERVICES, kids], branchId: B3 });
    expect(screen.queryByText('Kids haircut')).toBeNull();
    expect(screen.getByText('Haircut')).toBeTruthy();
  });

  it('Scenario: Hair colour — an option service shows its name and its duration, no price, and a tap opens its option picker', () => {
    picker();
    const row = screen.getByTestId(`pick-${SERVICES[3]?.id}`);
    expect(row.textContent).toBe('Colour1 h');
    fireEvent.click(row);
    expect(onPickOption).toHaveBeenCalledWith(SERVICES[3]);
  });

  it('an option service whose combinations differ in length shows the range', () => {
    const ranged = { ...SERVICES[3]!, duration_range: { min: 90, max: 120 } };
    picker({ services: [ranged] });
    expect(screen.getByTestId(`pick-${ranged.id}`).textContent).toBe('Colour1 h 30 min – 2 h');
  });

  it('Scenario: Not offered where it is not sold — an option service unpriced at the branch is not a row', () => {
    const B1 = '0199a3f2-0000-7000-8001-0000000000b1';
    picker({
      services: [{ ...SERVICES[3]!, unpriced_branch_ids: [B1] }, SERVICES[0]!],
      branchId: B1,
    });
    expect(screen.queryByText('Colour')).toBeNull();
    expect(screen.getByText('Haircut')).toBeTruthy();
  });

  it('after COMPLETE an option service asks "Why was this added?" first, then hands its reason on', async () => {
    picker({ askReason: true });
    fireEvent.click(screen.getByTestId(`pick-${SERVICES[3]?.id}`));
    const dialog = await screen.findByRole('alertdialog');
    expect(onPickOption).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Forgot' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    await vi.waitFor(() => expect(onPickOption).toHaveBeenCalledWith(SERVICES[3], 'Forgot'));
  });

  it('search narrows the list, in Myanmar too', () => {
    picker();
    fireEvent.change(screen.getByPlaceholderText('Search services'), { target: { value: 'sha' } });
    expect(screen.getAllByRole('button', { name: /Shave/ })).toHaveLength(1);
    expect(screen.queryByText('Haircut')).toBeNull();
    fireEvent.change(screen.getByPlaceholderText('Search services'), { target: { value: 'zzz' } });
    expect(screen.getByText('No service found')).toBeTruthy();
  });

  it('a tap picks the service', () => {
    const onPick = picker();
    fireEvent.click(screen.getByTestId(`pick-${SERVICES[1]?.id}`));
    expect(onPick).toHaveBeenCalledWith(SERVICES[1]?.id);
  });

  it('while the quote loads: the duration from the list, no price yet', () => {
    picker({ quote: undefined });
    expect(screen.getByTestId(`pick-${SERVICES[0]?.id}`).textContent).toBe('Haircut30 min');
  });

  it('after COMPLETE: "Why was this added?" first, then the pick carries added_reason', async () => {
    const onPick = picker({ askReason: true });
    fireEvent.click(screen.getByTestId(`pick-${SERVICES[1]?.id}`));
    expect(onPick).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain('Why was this added?');
    fireEvent.change(within(dialog).getByRole('textbox'), {
      target: { value: 'Customer asked for a shave at the counter' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    await vi.waitFor(() =>
      expect(onPick).toHaveBeenCalledWith(
        SERVICES[1]?.id,
        'Customer asked for a shave at the counter',
      ),
    );
  });
});
