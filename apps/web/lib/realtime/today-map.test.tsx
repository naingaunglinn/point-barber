// @vitest-environment jsdom
import { QueryClient } from '@tanstack/react-query';
import { act, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { VisitStatus } from '@point/shared';

import { renderStaff } from '../../test/render';
import { earningsKeys } from '../earnings/earnings.keys';
import { posKeys } from '../pos/pos.keys';
import { FakeRealtimeClient } from './client';
import { RealtimeProvider } from './provider';
import { TODAY_REALTIME_MAP } from './today-map';
import { useRealtime } from './use-realtime';

// add-realtime-gateway task 6.6 — notifications spec "The Today map" and "A key built from the envelope"
// (AD-TODAY-02 · AD-RT-01): the Today map invalidates the open visits and the visit or sale the event names.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
}));

const B3 = '0199a3f2-0000-7000-8001-0000000000b3';
const VISIT = '0199a3f2-0000-7000-8010-000000000001';
const SALE = '0199a3f2-0000-7000-8011-000000000001';
const envelope = (event: string, data: Record<string, unknown>) => ({
  event,
  at: '2026-10-05T10:05:00+06:30',
  branch_id: B3,
  entity_type: null,
  entity_id: null,
  actor_user_id: null,
  data,
});

function Today() {
  useRealtime(TODAY_REALTIME_MAP);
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
      <Today />
    </RealtimeProvider>,
    { client },
  );
  return { fake, invalidated, view };
}

describe('The Today map', () => {
  it('Scenario: visit.started invalidates the open visits and the visit', () => {
    const { fake, invalidated } = setup();
    act(() =>
      fake.emit('visit.started', envelope('visit.started', { visit_id: VISIT, sale_id: SALE })),
    );
    expect(invalidated).toStrictEqual([
      [...posKeys.openVisits],
      [...posKeys.visit(VISIT)],
      [...earningsKeys.all],
    ]);
  });

  it('Scenario: A key built from the envelope — sale.updated invalidates the sale and the open visits', () => {
    const { fake, invalidated } = setup();
    act(() =>
      fake.emit('sale.updated', envelope('sale.updated', { sale_id: SALE, change: 'lines' })),
    );
    expect(invalidated).toStrictEqual([
      [...posKeys.openVisits],
      [...posKeys.sale(SALE)],
      [...earningsKeys.all],
    ]);
  });

  it.each(['visit.completed', 'visit.incomplete', 'visit.finished'])(
    '%s refetches the visit',
    (name) => {
      const { fake, invalidated } = setup();
      act(() =>
        fake.emit(
          name,
          envelope(name, { visit_id: VISIT, sale_id: SALE, status: VisitStatus.COMPLETED }),
        ),
      );
      expect(invalidated).toStrictEqual([
        [...posKeys.openVisits],
        [...posKeys.visit(VISIT)],
        [...earningsKeys.all],
      ]);
    },
  );

  it.each(['sale.finished', 'sale.cancelled'])('%s refetches the sale', (name) => {
    const { fake, invalidated } = setup();
    act(() => fake.emit(name, envelope(name, { sale_id: SALE })));
    expect(invalidated).toStrictEqual([
      [...posKeys.openVisits],
      [...posKeys.sale(SALE)],
      [...earningsKeys.all],
    ]);
  });

  it('an event with no id still refetches the open visits', () => {
    const { fake, invalidated } = setup();
    act(() => fake.emit('sale.updated', envelope('sale.updated', {})));
    expect(invalidated).toStrictEqual([[...posKeys.openVisits], [...earningsKeys.all]]);
  });

  it('nothing after unmount, and the safety net is the open visits', () => {
    const { fake, invalidated, view } = setup();
    expect(TODAY_REALTIME_MAP.safetyNet).toStrictEqual([posKeys.openVisits]);
    view.unmount();
    act(() => fake.emit('visit.started', envelope('visit.started', { visit_id: VISIT })));
    expect(invalidated).toStrictEqual([]);
  });
});
