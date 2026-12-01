// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { type ReceiptListItemDto, receiptListItemSchema } from '@point/shared';

import { renderStaff } from '../../test/render';
import { ReceiptRow, receiptHref } from './ReceiptRow';

// add-receipts-list-lookup task 4.2 — one row: number, time, barbers and the "Refund" badge, never an amount
// (AD-PERM-05 · owner RL6); the row opens the receipt page of its kind (RL5).
const SALE = '0199a3f2-0000-7000-8006-000000000001';
const REFUND = '0199a3f2-0000-7000-800b-000000000001';
const item = (overrides: Partial<ReceiptListItemDto> = {}): ReceiptListItemDto =>
  receiptListItemSchema.parse({
    kind: 'sale',
    number: 'B3-2026-OCT-00001',
    sale_id: SALE,
    refund_id: null,
    issued_at: '2026-10-05T10:42:00+06:30',
    barbers: ['Ko Aung'],
    ...overrides,
  });

describe('ReceiptRow', () => {
  it('a sale — number, 10:42 AM, the barber, a link to the sale receipt, no badge', () => {
    renderStaff(
      <ul>
        <ReceiptRow item={item()} />
      </ul>,
    );
    const link = screen.getByRole('link');
    expect(link.getAttribute('href')).toBe(`/receipts/sale/${SALE}`);
    expect(link.textContent).toContain('B3-2026-OCT-00001');
    expect(link.textContent).toContain('10:42 AM');
    expect(link.textContent).toContain('Ko Aung');
    expect(screen.queryByTestId('receipt-refund-badge')).toBeNull();
    expect(link.textContent).not.toMatch(/Ks|\d,\d{3}/);
  });

  it('a refund — the badge "Refund" and the link to the refund receipt', () => {
    const refund = item({
      kind: 'refund',
      number: 'B3-RF-2026-OCT-00001',
      refund_id: REFUND,
      barbers: ['Ko Aung', 'Ko Min'],
    });
    renderStaff(
      <ul>
        <ReceiptRow item={refund} />
      </ul>,
    );
    expect(screen.getByTestId('receipt-refund-badge').textContent).toBe('Refund');
    expect(screen.getByRole('link').getAttribute('href')).toBe(`/receipts/refund/${REFUND}`);
    expect(screen.getByRole('link').textContent).toContain('Ko Aung · Ko Min');
  });

  it('a product-only sale has no barbers', () => {
    renderStaff(
      <ul>
        <ReceiptRow item={item({ barbers: [] })} />
      </ul>,
    );
    expect(screen.getByRole('link').textContent).toBe('B3-2026-OCT-0000110:42 AM');
  });

  it('receiptHref falls back to the sale of a refund row without its id', () => {
    expect(receiptHref({ kind: 'refund', sale_id: SALE, refund_id: null })).toBe(
      `/receipts/sale/${SALE}`,
    );
  });
});
