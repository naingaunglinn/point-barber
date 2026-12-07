// @vitest-environment jsdom
import { QueryClient } from '@tanstack/react-query';
import { act, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderStaff } from '../../test/render';
import { catalogueKeys } from '../products/products.keys';
import { purchaseKeys } from '../purchases/purchases.keys';
import { FakeRealtimeClient } from './client';
import { RealtimeProvider } from './provider';
import { PURCHASES_REALTIME_MAP } from './purchases-map';
import { useRealtime } from './use-realtime';

// add-purchases task 8.1 — spec "Post tells the drafter and the branches" (API-RT-03 · AD-PERF-03): the post of a
// purchase refetches the purchases lists, the page of that purchase, the list that waits to post and the product
// pages, which show the new stock and the last cost.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
}));

const B3 = '0199a3f2-0000-7000-8001-0000000000b3';
const PURCHASE = '0199a3f2-0000-7000-9000-0000000000a1';
const envelope = (data: Record<string, unknown>) => ({
  event: 'stock.purchase_posted',
  at: '2026-10-05T10:05:00+06:30',
  branch_id: B3,
  entity_type: 'purchases',
  entity_id: PURCHASE,
  actor_user_id: null,
  data,
});

function Purchases() {
  useRealtime(PURCHASES_REALTIME_MAP);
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
      <Purchases />
    </RealtimeProvider>,
    { client },
  );
  return { fake, invalidated, view };
}

describe('The purchases map', () => {
  it('Scenario: stock.purchase_posted refetches the lists, the purchase, the waiting list and the product pages', () => {
    const { fake, invalidated } = setup();
    act(() =>
      fake.emit('stock.purchase_posted', envelope({ purchase_id: PURCHASE, branch_ids: [B3] })),
    );
    expect(invalidated).toStrictEqual([
      [...purchaseKeys.list],
      [...purchaseKeys.detail(PURCHASE)],
      [...purchaseKeys.waiting],
      [...catalogueKeys.productRoot],
    ]);
  });

  it('an event with no purchase id still refetches the lists, the waiting list and the product pages', () => {
    const { fake, invalidated } = setup();
    act(() => fake.emit('stock.purchase_posted', envelope({ branch_ids: [B3] })));
    expect(invalidated).toStrictEqual([
      [...purchaseKeys.list],
      [...purchaseKeys.waiting],
      [...catalogueKeys.productRoot],
    ]);
  });

  it('nothing after unmount, and the safety net is the lists and the waiting list', () => {
    const { fake, invalidated, view } = setup();
    expect(PURCHASES_REALTIME_MAP.safetyNet).toStrictEqual([
      purchaseKeys.list,
      purchaseKeys.waiting,
    ]);
    view.unmount();
    act(() =>
      fake.emit('stock.purchase_posted', envelope({ purchase_id: PURCHASE, branch_ids: [B3] })),
    );
    expect(invalidated).toStrictEqual([]);
  });
});
