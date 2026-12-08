// @vitest-environment jsdom
import { QueryClient } from '@tanstack/react-query';
import { act, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderStaff } from '../../test/render';
import { FakeRealtimeClient } from '../realtime/client';
import { RealtimeProvider } from '../realtime/provider';
import { useRealtime } from '../realtime/use-realtime';
import { transferKeys } from './transfer.keys';
import { TRANSFERS_REALTIME_MAP } from './transfers-map';

// add-stock-transfers task 7.1 — spec "Send announces the transfer to its receiver" and "Receive tells the creator and the
// sender" (Part 6 §11 · API-RT-03 · AD-PERF-03 · AD-RT-01): `stock.transfer_sent` and `stock.transfer_received` invalidate
// the lists, the transfer they name and Today's card; without an id the whole families. A fake socket event, as the
// counts map's test.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
}));

const B1 = '0199a3f2-0000-7000-8001-0000000000b1';
const TRANSFER = '0199a3f2-0000-7000-8018-000000000001';
const envelope = (
  event: string,
  data: Record<string, unknown>,
  entityId: string | null = null,
) => ({
  event,
  at: '2026-10-05T10:05:00+06:30',
  branch_id: B1,
  entity_type: 'stock_transfers',
  entity_id: entityId,
  actor_user_id: null,
  data,
});

function Screen() {
  useRealtime(TRANSFERS_REALTIME_MAP);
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

describe('The transfers map', () => {
  it('Scenario: Ko Zaw sends T1 — the lists, the transfer and Ko Aung’s Today card are invalidated', () => {
    const { fake, invalidated } = setup();
    act(() =>
      fake.emit(
        'stock.transfer_sent',
        envelope('stock.transfer_sent', {
          transfer_id: TRANSFER,
          from_branch_id: B1,
          to_branch_id: B1,
          receiver_type: 1,
          receiver_employee_id: null,
          line_count: 1,
        }),
      ),
    );
    expect(invalidated).toStrictEqual([
      [...transferKeys.list],
      [...transferKeys.one(TRANSFER)],
      [...transferKeys.mine],
    ]);
  });

  it('Scenario: Ko Aung receives it — the same three keys, the id taken from the envelope when the payload has none', () => {
    const { fake, invalidated } = setup();
    act(() =>
      fake.emit(
        'stock.transfer_received',
        envelope('stock.transfer_received', { short: 1, over: 0 }, TRANSFER),
      ),
    );
    expect(invalidated).toStrictEqual([
      [...transferKeys.list],
      [...transferKeys.one(TRANSFER)],
      [...transferKeys.mine],
    ]);
  });

  it('falls back to the families when the event names no transfer', () => {
    const { fake, invalidated } = setup();
    act(() => fake.emit('stock.transfer_sent', envelope('stock.transfer_sent', {})));
    expect(invalidated).toStrictEqual([
      [...transferKeys.list],
      [...transferKeys.oneAll],
      [...transferKeys.mine],
    ]);
  });

  it('keeps the lists, the transfers and the card as its safety net, and does nothing after unmount', () => {
    const { fake, invalidated, view } = setup();
    expect(TRANSFERS_REALTIME_MAP.safetyNet).toStrictEqual([
      transferKeys.list,
      transferKeys.oneAll,
      transferKeys.mine,
    ]);
    view.unmount();
    act(() => fake.emit('stock.transfer_sent', envelope('stock.transfer_sent', {}, TRANSFER)));
    expect(invalidated).toStrictEqual([]);
  });
});
