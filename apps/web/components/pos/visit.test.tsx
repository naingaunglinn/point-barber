// @vitest-environment jsdom
import { LocationType, SaleItemLineType, type SaleItemDto, type VisitDto } from '@point/shared';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { renderStaff } from '../../test/render';
import { SaleLines } from './SaleLines';
import { VisitHeader } from './VisitHeader';

// add-walkin-visit-checkout tasks 11.2 / 11.3 (presentational part) — visits spec "The visit screen"
// (AD-POS-04 · AD-POS-06 · AD-POS-11 · D-VIS-05): the sticky header with customer or Walk-in, performer,
// branch, start time and minutes; the lines with price, duration and performer, a removed line struck
// through, removal with a reason.
const visit = (customer: string | null = null) =>
  ({
    id: 'v1',
    started_at: '2026-10-05T10:02:00+06:30',
    performed_by: { id: 'e004', display_name: 'Ko Aung' },
    proxy_reason: null,
    started_by: { user_id: 'u-aung', display_name: 'Ko Aung' },
    sale: { customer: customer === null ? null : { id: 'c1', name: customer, phone: '' } },
  }) as unknown as VisitDto;

const item = (id: string, en: string, mm: string, price: number, removed = false) =>
  ({
    id,
    service_id: `svc-${id}`,
    description_en: en,
    description_mm: mm,
    unit_price_amount: price,
    removed_at: removed ? '2026-10-05T10:20:00+06:30' : null,
    effective_performed_by: { id: 'e004', display_name: 'Ko Aung' },
  }) as unknown as SaleItemDto;

describe('VisitHeader (task 11.2)', () => {
  it('Walk-in, Ko Aung, Point 3.0, "Started 10:02 AM · 40 min"', () => {
    renderStaff(<VisitHeader visit={visit()} branchName="Point 3.0" />);
    expect(screen.getByTestId('visit-customer').textContent).toBe('Walk-in');
    expect(screen.getByText('Ko Aung')).toBeTruthy();
    expect(screen.getByText('Point 3.0')).toBeTruthy();
    expect(screen.getByTestId('visit-started').textContent).toBe('Started 10:02 AM · 40 min');
  });

  it('the customer name once the sale has one; Myanmar labels', () => {
    renderStaff(<VisitHeader visit={visit('Ma Su')} branchName="Point 3.0" />, { locale: 'my' });
    expect(screen.getByTestId('visit-customer').textContent).toBe('Ma Su');
    expect(screen.getByTestId('visit-started').textContent).toContain('စတဲ့အချိန်');
  });

  it('sticks under the AppShell top bar, not behind it — offset by its 65 px / 63 px height', () => {
    renderStaff(<VisitHeader visit={visit()} branchName="Point 3.0" />);
    const classes = screen.getByTestId('visit-header').className.split(' ');
    expect(classes).toEqual(expect.arrayContaining(['sticky', 'top-16', 'md:top-15', 'z-10']));
    expect(classes).not.toContain('top-0');
  });
});

describe('VisitHeader — recorded for another barber (add-proxy-recording task 4.2 · AD-CMP-06)', () => {
  it('shows "Recorded by Ko Min" beside the performer Ko Aung, in both languages', () => {
    const proxy = {
      ...visit(),
      proxy_reason: 1,
      started_by: { user_id: 'u-min', display_name: 'Ko Min' },
    } as unknown as VisitDto;
    renderStaff(<VisitHeader visit={proxy} branchName="Point 3.0" />);
    expect(screen.getByText('Ko Aung')).toBeTruthy();
    expect(screen.getByText('Recorded by Ko Min')).toBeTruthy();
  });

  it('an own visit has no flag', () => {
    renderStaff(<VisitHeader visit={visit()} branchName="Point 3.0" />);
    expect(screen.queryByText(/Recorded by/)).toBeNull();
  });
});

describe('SaleLines (task 11.3)', () => {
  const lines = [
    item('1', 'Haircut', 'ဆံပင်ညှပ်', 8000),
    item('2', 'Shave', 'မုတ်ဆိတ်ရိတ်', 3000, true),
  ];

  it('name, price, duration and performer; a removed line struck through without Remove', () => {
    renderStaff(
      <SaleLines items={lines} durations={new Map([['svc-1', 30]])} canEdit onRemove={() => {}} />,
    );
    const [haircut, shave] = within(screen.getByTestId('sale-lines')).getAllByRole('listitem');
    expect(haircut?.textContent).toContain('Haircut');
    expect(haircut?.textContent).toContain('8,000 Ks');
    expect(haircut?.textContent).toContain('30 min');
    expect(haircut?.textContent).toContain('Ko Aung');
    expect(shave?.getAttribute('data-removed')).toBe('true');
    expect(shave?.querySelector('.line-through')).not.toBeNull();
    expect(within(shave as HTMLElement).queryByRole('button', { name: /^Remove/ })).toBeNull();
  });

  it('Remove asks for the reason and sends it', async () => {
    const onRemove = vi.fn();
    renderStaff(<SaleLines items={lines} canEdit onRemove={onRemove} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Haircut' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain('Haircut stays on the sale');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Wrong service' } });
    fireEvent.click(
      within(dialog).getAllByRole('button', { name: 'Remove' }).at(-1) as HTMLElement,
    );
    await vi.waitFor(() => expect(onRemove).toHaveBeenCalledWith('1', 'Wrong service'));
  });

  it('no edit_lines → no Remove', () => {
    renderStaff(<SaleLines items={lines} canEdit={false} onRemove={() => {}} />);
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
  });

  it('each "Remove" is named by its line\'s service, in both languages', () => {
    const open = [
      item('1', 'Haircut', 'ဆံပင်ညှပ်', 8000),
      item('3', 'Shave', 'မုတ်ဆိတ်ရိတ်', 3000),
    ];
    const view = renderStaff(<SaleLines items={open} canEdit onRemove={() => {}} />);
    expect(
      screen.getAllByRole('button', { name: /^Remove/ }).map((b) => b.getAttribute('aria-label')),
    ).toStrictEqual(['Remove Haircut', 'Remove Shave']);
    view.unmount();
    renderStaff(<SaleLines items={open} canEdit onRemove={() => {}} />, { locale: 'my' });
    const [first] = within(screen.getByTestId('sale-lines')).getAllByRole('button');
    expect(first?.getAttribute('aria-label')).toBe(`${first?.textContent} ဆံပင်ညှပ်`);
  });
});

// add-home-service-visits tasks 4.4 / 4.5 — "The in-progress screen shows the home flag, the address and the fee
// line without a remove control" (AD-POS-04 · AD-CMP-06 · AD-PERM-02 · D-SVC-06).
describe('A HOME visit (add-home-service-visits R15)', () => {
  const home = {
    ...visit(),
    location_type: LocationType.HOME,
    home_address: 'No. 5, Example Road',
  } as unknown as VisitDto;

  it('the header carries the flag "Home service" and the address; a shop visit has neither', () => {
    renderStaff(<VisitHeader visit={home} branchName="Point 3.0" />);
    expect(screen.getByText('Home service')).toBeTruthy();
    expect(screen.getByTestId('visit-home-address').textContent).toBe('No. 5, Example Road');
    cleanup();
    renderStaff(<VisitHeader visit={visit()} branchName="Point 3.0" />);
    expect(screen.queryByText('Home service')).toBeNull();
    expect(screen.queryByTestId('visit-home-address')).toBeNull();
  });

  it('the fee row follows the services with no Remove; the Haircut keeps "Remove Haircut"', () => {
    const fee = {
      ...item('f', 'Transport fee', 'ကားခ', 6000),
      service_id: null,
      line_type: SaleItemLineType.TRANSPORT_FEE,
      effective_performed_by: null,
    } as unknown as SaleItemDto;
    renderStaff(
      <SaleLines
        items={[{ ...item('1', 'Haircut', 'ဆံပင်ညှပ်', 8000), line_type: 1 } as SaleItemDto, fee]}
        canEdit
        onRemove={() => {}}
      />,
    );
    const [haircut, feeRow] = within(screen.getByTestId('sale-lines')).getAllByRole('listitem');
    expect(haircut?.textContent).toContain('Haircut');
    expect(feeRow?.textContent).toContain('Transport fee');
    expect(feeRow?.textContent).toContain('6,000 Ks');
    expect(within(feeRow as HTMLElement).queryByRole('button')).toBeNull();
    expect(
      screen.getAllByRole('button', { name: /^Remove/ }).map((b) => b.getAttribute('aria-label')),
    ).toStrictEqual(['Remove Haircut']);
  });
});
