// @vitest-environment jsdom
import { QueryClient } from '@tanstack/react-query';
import { act, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderStaff } from '../../test/render';
import { FakeRealtimeClient } from '../realtime/client';
import { RealtimeProvider } from '../realtime/provider';
import { useRealtime } from '../realtime/use-realtime';
import { STOCK_REALTIME_MAP } from './stock-map';
import { stockKeys } from './stock.keys';

// add-stock-levels-usage task 8.1 — spec "Stock events carry ids, status and counts only" (Part 6 §11 · API-RT-03 ·
// AD-PERF-03 · AD-RT-01): `stock.changed` invalidates the levels, the movements and the picker of its branch;
// `stock.low` the levels. A fake socket event, as the counts map's test.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
}));

const B3 = '0199a3f2-0000-7000-8001-0000000000b3';
const SHAMPOO = '0199a3f2-0000-7000-8005-000000000003';
const envelope = (event: string, data: Record<string, unknown>, branchId: string | null = B3) => ({
  event,
  at: '2026-10-05T10:05:00+06:30',
  branch_id: branchId,
  entity_type: null,
  entity_id: null,
  actor_user_id: null,
  data,
});

function Screen() {
  useRealtime(STOCK_REALTIME_MAP);
  return null;
}

afterEach(cleanup);

function setup() {
  const fake = new FakeRealtimeClient();
  const client = new QueryClient();
  const invalidated: unknown[][] = [];
  vi.spyOn(client, 'invalidateQueries').mockImplementation((filters) => {
    invalidated.push([...(filters?.queryKey ?? [])]);
    return Promise.resolve();
  });
  renderStaff(
    <RealtimeProvider createClient={() => fake}>
      <Screen />
    </RealtimeProvider>,
    { client },
  );
  return { fake, invalidated };
}

describe('The stock map', () => {
  it('Scenario: Ko Aung records a usage — the levels, the movements and the picker of B3 are invalidated', () => {
    const { fake, invalidated } = setup();
    act(() =>
      fake.emit(
        'stock.changed',
        envelope('stock.changed', { branch_id: B3, product_ids: [SHAMPOO], source: 'usage' }),
      ),
    );
    expect(invalidated).toStrictEqual([
      [...stockKeys.levels],
      [...stockKeys.movements],
      [...stockKeys.pickerOf(B3)],
    ]);
  });

  it('takes the branch from the envelope when the payload has none, and falls back to every picker', () => {
    const { fake, invalidated } = setup();
    act(() => fake.emit('stock.changed', envelope('stock.changed', {})));
    expect(invalidated.at(-1)).toStrictEqual([...stockKeys.pickerOf(B3)]);
    invalidated.length = 0;
    act(() => fake.emit('stock.changed', envelope('stock.changed', {}, null)));
    expect(invalidated.at(-1)).toStrictEqual([...stockKeys.pickerAll]);
  });

  it('Scenario: A row crosses to low — only the levels are invalidated', () => {
    const { fake, invalidated } = setup();
    act(() =>
      fake.emit(
        'stock.low',
        envelope('stock.low', {
          branch_id: B3,
          product_id: SHAMPOO,
          quantity_on_hand: 2,
          threshold: 2,
        }),
      ),
    );
    expect(invalidated).toStrictEqual([[...stockKeys.levels]]);
  });

  it('lists the three families as the safety net', () => {
    expect(STOCK_REALTIME_MAP.safetyNet).toStrictEqual([
      stockKeys.levels,
      stockKeys.movements,
      stockKeys.pickerAll,
    ]);
  });
});
