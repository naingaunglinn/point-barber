// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it } from 'vitest';

import { loadMessages } from '@point/i18n';
import { StockTransferStatus } from '@point/shared';

import { listItemOf } from '../../test/transfer-fixtures';
import { TransferStatusCell } from './TransferStatusCell';

// add-stock-transfers task 6.2 — spec "The transfers screens" (AD-CMP-05): DRAFT neutral, SENT "In transit" info,
// RECEIVED success with the warning flag "Short N" / "Over N", CANCELLED muted.
afterEach(cleanup);

function show(overrides: Parameters<typeof listItemOf>[0], locale: 'en' | 'my' = 'en') {
  render(
    <NextIntlClientProvider locale={locale} messages={loadMessages(locale)}>
      <TransferStatusCell item={listItemOf(overrides)} />
    </NextIntlClientProvider>,
  );
}

describe('TransferStatusCell', () => {
  it.each([
    [StockTransferStatus.DRAFT, 'Draft', 'neutral'],
    [StockTransferStatus.SENT, 'In transit', 'info'],
    [StockTransferStatus.RECEIVED, 'Received', 'success'],
    [StockTransferStatus.CANCELLED, 'Cancelled', 'muted'],
  ])('status %i reads "%s" in the %s tone', (status, label, tone) => {
    show({ status, flags: [] });
    const badge = document.querySelector('[data-slot="status-badge"]');
    expect(badge?.textContent).toBe(label);
    expect(badge?.getAttribute('data-tone')).toBe(tone);
    expect(document.querySelector('[data-slot="flag-chip"]')).toBeNull();
  });

  it('Scenario: A short receipt carries "Short 1", an over receipt "Over 2", both warning', () => {
    show({
      status: StockTransferStatus.RECEIVED,
      quantity_sent: 5,
      quantity_received: 4,
      flags: ['short'],
    });
    expect(
      screen.getByText('Short 1').closest('[data-slot="flag-chip"]')?.getAttribute('data-tone'),
    ).toBe('warning');
    cleanup();
    show({
      status: StockTransferStatus.RECEIVED,
      quantity_sent: 5,
      quantity_received: 7,
      flags: ['over'],
    });
    expect(screen.getByText('Over 2')).toBeTruthy();
  });

  it('Scenario: A short and an over line together cannot be counted from the sums — the row says so', () => {
    show({
      status: StockTransferStatus.RECEIVED,
      quantity_sent: 5,
      quantity_received: 5,
      flags: ['short', 'over'],
    });
    expect(screen.getByText('Short and over')).toBeTruthy();
    expect(document.querySelector('[data-slot="flag-chip"]')).toBeNull();
  });

  it('Scenario: In Myanmar the badge and the flag read in Myanmar', () => {
    show(
      {
        status: StockTransferStatus.RECEIVED,
        quantity_sent: 5,
        quantity_received: 4,
        flags: ['short'],
      },
      'my',
    );
    expect(screen.getByText('လက်ခံပြီး')).toBeTruthy();
    expect(screen.getByText('လို 1')).toBeTruthy();
  });
});
