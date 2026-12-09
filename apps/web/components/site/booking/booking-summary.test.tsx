// @vitest-environment jsdom
import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { renderSite } from '../../../test/render-site';
import { SummaryBar, SummaryPanel, type BookingSummaryProps } from './BookingSummary';

// add-public-booking-modal task 8.3 — the summary column and the sticky bar (FE-BK-13 · FE-FMT-01): Haircut + Shave
// = 11,000 Ks (8,000 + 3,000), 45 minutes; Continue disabled with the missing item named.
const props = (patch: Partial<BookingSummaryProps> = {}): BookingSummaryProps => ({
  locale: 'en',
  model: {
    branchName: 'Point 3.0',
    lines: [
      { id: 'h', name: 'Haircut', durationMinutes: 30, priceAmount: 8000 },
      { id: 's', name: 'Shave', durationMinutes: 15, priceAmount: 3000 },
    ],
    barberName: 'Ko Min',
    whenText: null,
    transportFeeAmount: null,
    totalAmount: 11000,
    durationMinutes: 45,
  },
  missing: null,
  onContinue: vi.fn(),
  onChange: vi.fn(),
  ...patch,
});

describe('SummaryPanel', () => {
  it('lists the branch, the services, the barber and the total', () => {
    renderSite(<SummaryPanel {...props()} />);
    const panel = screen.getByRole('complementary', { name: 'Your booking' });
    expect(within(panel).getByText('Point 3.0')).toBeTruthy();
    expect(within(panel).getByText('Haircut')).toBeTruthy();
    expect(within(panel).getByText('8,000 Ks')).toBeTruthy();
    expect(within(panel).getByText('Ko Min')).toBeTruthy();
    expect(within(panel).getByText('11,000 Ks')).toBeTruthy();
  });

  it('at home it adds the transport fee and says so (FE-BK-15)', () => {
    const base = props();
    renderSite(
      <SummaryPanel
        {...props({ model: { ...base.model, transportFeeAmount: 6000, totalAmount: 17000 } })}
      />,
    );
    expect(screen.getByText('Includes 6,000 Ks transport fee for home service')).toBeTruthy();
    expect(screen.getByText('17,000 Ks')).toBeTruthy();
  });

  it('shows no transport sentence away from home', () => {
    renderSite(<SummaryPanel {...props()} />);
    expect(screen.queryByText(/transport fee for home service/)).toBeNull();
  });

  it('Change on a row jumps to its step', () => {
    const onChange = vi.fn();
    renderSite(<SummaryPanel {...props({ onChange })} />);
    const barber = document.querySelector('[data-slot="summary-barber"]');
    fireEvent.click(within(barber as HTMLElement).getByRole('button', { name: 'Change' }));
    expect(onChange).toHaveBeenCalledWith('barber');
  });

  it('Continue is disabled and names the missing item', () => {
    const onContinue = vi.fn();
    renderSite(<SummaryPanel {...props({ missing: 'time', onContinue })} />);
    const button = screen.getByRole('button', { name: 'Continue' });
    expect(button).toHaveProperty('disabled', true);
    expect(screen.getByText('Choose a time')).toBeTruthy();
    fireEvent.click(button);
    expect(onContinue).not.toHaveBeenCalled();
  });

  it('Continue works once nothing is missing', () => {
    const onContinue = vi.fn();
    renderSite(<SummaryPanel {...props({ onContinue })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onContinue).toHaveBeenCalledOnce();
  });

  it('the Myanmar texts', () => {
    renderSite(<SummaryPanel {...props({ missing: 'services' })} />, { locale: 'my' });
    expect(screen.getByText('ဝန်ဆောင်မှု ရွေးပါ')).toBeTruthy();
  });
});

describe('SummaryBar', () => {
  it('reads "2 services · 45 min · 11,000 Ks" and opens the full summary as a sheet', () => {
    renderSite(<SummaryBar {...props()} />);
    const bar = screen.getByRole('button', { name: 'Show summary' });
    expect(bar.textContent).toBe('2 services · 45 min · 11,000 Ks');
    fireEvent.click(bar);
    const sheet = screen.getByRole('dialog', { name: 'Your booking' });
    expect(within(sheet).getByText('Haircut')).toBeTruthy();
  });

  it('Change inside the sheet closes it and jumps to the step', () => {
    const onChange = vi.fn();
    renderSite(<SummaryBar {...props({ onChange })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show summary' }));
    const sheet = screen.getByRole('dialog', { name: 'Your booking' });
    const branch = sheet.querySelector('[data-slot="summary-branch"]');
    fireEvent.click(within(branch as HTMLElement).getByRole('button', { name: 'Change' }));
    expect(onChange).toHaveBeenCalledWith('branch');
  });
});
