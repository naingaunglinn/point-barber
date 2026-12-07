// @vitest-environment jsdom
import { QueryClient } from '@tanstack/react-query';
import { act, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { StockCountStatus } from '@point/shared';

import { renderStaff } from '../../test/render';
import { FakeRealtimeClient } from '../realtime/client';
import { RealtimeProvider } from '../realtime/provider';
import { useRealtime } from '../realtime/use-realtime';
import { countKeys } from './count.keys';
import { COUNTS_REALTIME_MAP } from './counts-map';

// add-stock-counts task 6.7 — spec "Phones counting together stay in step" (Part 6 §11 · AD-PERF-03 · AD-RT-01):
// `stock.count_updated` invalidates the lists and the count and the review it names; without an id the whole
// families. A fake socket event, as the Today map's test.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
}));

const B3 = '0199a3f2-0000-7000-8001-0000000000b3';
const COUNT = '0199a3f2-0000-7000-8017-000000000001';
const envelope = (data: Record<string, unknown>, entityId: string | null = null) => ({
  event: 'stock.count_updated',
  at: '2026-10-05T10:05:00+06:30',
  branch_id: B3,
  entity_type: 'stock_counts',
  entity_id: entityId,
  actor_user_id: null,
  data,
});

function Screen() {
  useRealtime(COUNTS_REALTIME_MAP);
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
  const view = renderStaff(
    <RealtimeProvider createClient={() => fake}>
      <Screen />
    </RealtimeProvider>,
    { client },
  );
  return { fake, invalidated, view };
}

describe('The stock counts map', () => {
  it('Scenario: A second phone enters a line — the lists, the count and its review are invalidated', () => {
    const { fake, invalidated } = setup();
    act(() =>
      fake.emit(
        'stock.count_updated',
        envelope({ count_id: COUNT, status: StockCountStatus.IN_PROGRESS, counted: 2, total: 3 }),
      ),
    );
    expect(invalidated).toStrictEqual([
      [...countKeys.list],
      [...countKeys.one(COUNT)],
      [...countKeys.reviewOf(COUNT)],
    ]);
  });

  it('takes the id from the envelope when the payload has none, and falls back to the families', () => {
    const { fake, invalidated } = setup();
    act(() => fake.emit('stock.count_updated', envelope({}, COUNT)));
    expect(invalidated.at(-1)).toStrictEqual([...countKeys.reviewOf(COUNT)]);
    invalidated.length = 0;
    act(() => fake.emit('stock.count_updated', envelope({})));
    expect(invalidated).toStrictEqual([
      [...countKeys.list],
      [...countKeys.oneAll],
      [...countKeys.reviewAll],
    ]);
  });

  it('keeps the lists, the counts and the reviews as its safety net, and does nothing after unmount', () => {
    const { fake, invalidated, view } = setup();
    expect(COUNTS_REALTIME_MAP.safetyNet).toStrictEqual([
      countKeys.list,
      countKeys.oneAll,
      countKeys.reviewAll,
    ]);
    view.unmount();
    act(() => fake.emit('stock.count_updated', envelope({ count_id: COUNT })));
    expect(invalidated).toStrictEqual([]);
  });
});
