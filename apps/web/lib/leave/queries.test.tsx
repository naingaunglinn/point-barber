// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LEAVES, L, page } from '../../test/leave-fixtures';
import { routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';
import { ME_QUERY_KEY } from '../session/use-me';
import { leaveKeys } from './leave.keys';
import {
  useApproveLeave,
  useCancelLeave,
  useLeaves,
  useMyLeaves,
  useRejectLeave,
  useRequestLeave,
  useUpdateLeave,
} from './queries';

// add-leave-requests task 6.2 — "every own mutation invalidates the four keys of D10" (AD-PERF-03 · design
// D10): both lists and the drawer's two reads load again after each of the five writes — and `['me']`, the
// session's own query, is left alone. The `useRealtime()` map follows in part B2.
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

function harness() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { readonly children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
}

const seeded = (client: QueryClient) => {
  const keys = {
    team: leaveKeys.teamPage({ status: [1], limit: 25, cursor: null }),
    mine: leaveKeys.minePage({ status: [], limit: 25, cursor: null }),
    detail: leaveKeys.detail(L.aung),
    affected: leaveKeys.affected(L.aung),
  };
  for (const key of Object.values(keys)) client.setQueryData(key, {});
  client.setQueryData(ME_QUERY_KEY, { user: 'me' });
  return keys;
};
const invalidated = (client: QueryClient, key: readonly unknown[]) =>
  client.getQueryState(key)?.isInvalidated === true;

describe('leave queries (task 6.2)', () => {
  it('the two lists page by cursor under their own keys: Ma Hnin’s filters and Ko Aung’s own leaves', async () => {
    routeFetch(fetchMock, {
      [`GET /api/v1/leaves?branch_id=${L.hnin}&employee_id=${L.min}&status=1&status=2&from=2026-10-01&to=2026-10-31&limit=25`]:
        json(200, page([LEAVES.aung], 'next-1')),
      [`GET /api/v1/leaves?branch_id=${L.hnin}&employee_id=${L.min}&status=1&status=2&from=2026-10-01&to=2026-10-31&limit=25&cursor=next-1`]:
        json(200, page([LEAVES.min])),
      'GET /api/v1/me/leaves?limit=25': json(200, page([LEAVES.aung])),
    });
    const { client, wrapper } = harness();
    const team = renderHook(
      () =>
        useLeaves({
          branchId: L.hnin,
          employeeId: L.min,
          status: [1, 2],
          from: '2026-10-01',
          to: '2026-10-31',
        }),
      { wrapper },
    );
    await waitFor(() =>
      expect(team.result.current.items.map((leave) => leave.id)).toStrictEqual([L.aung]),
    );
    expect(team.result.current.hasNext).toBe(true);
    act(() => team.result.current.next());
    await waitFor(() =>
      expect(team.result.current.items.map((leave) => leave.id)).toStrictEqual([L.min]),
    );
    expect(team.result.current.hasPrevious).toBe(true);
    act(() => team.result.current.previous());
    await waitFor(() =>
      expect(team.result.current.items.map((leave) => leave.id)).toStrictEqual([L.aung]),
    );
    const mine = renderHook(() => useMyLeaves(), { wrapper });
    await waitFor(() => expect(mine.result.current.items).toHaveLength(1));
    expect(client.getQueryCache().findAll({ queryKey: leaveKeys.team })).toHaveLength(2);
    expect(client.getQueryCache().findAll({ queryKey: leaveKeys.mine })).toHaveLength(1);
  });

  it('each own write invalidates both lists and the drawer’s reads, never /me', async () => {
    const writes = [
      [
        'POST',
        '/api/v1/leaves',
        (h: ReturnType<typeof harness>) => renderHook(() => useRequestLeave(), h),
        { leave_type_id: L.aung },
      ],
      [
        'PATCH',
        `/api/v1/leaves/${L.aung}`,
        (h: ReturnType<typeof harness>) => renderHook(() => useUpdateLeave(L.aung), h),
        { reason: 'x' },
      ],
      [
        'POST',
        `/api/v1/leaves/${L.aung}/cancel`,
        (h: ReturnType<typeof harness>) => renderHook(() => useCancelLeave(L.aung), h),
        {},
      ],
      [
        'POST',
        `/api/v1/leaves/${L.aung}/approve`,
        (h: ReturnType<typeof harness>) => renderHook(() => useApproveLeave(L.aung), h),
        {},
      ],
      [
        'POST',
        `/api/v1/leaves/${L.aung}/reject`,
        (h: ReturnType<typeof harness>) => renderHook(() => useRejectLeave(L.aung), h),
        { decision_note: 'n' },
      ],
    ] as const;
    for (const [method, path, hook, body] of writes) {
      fetchMock.mockReset();
      routeFetch(fetchMock, { [`${method} ${path}`]: json(200, LEAVES.aung) });
      const h = harness();
      const keys = seeded(h.client);
      const { result } = hook(h);
      await act(async () => {
        await (result.current.mutateAsync as (body: unknown) => Promise<unknown>)(body);
      });
      for (const key of Object.values(keys))
        expect(invalidated(h.client, key), `${method} ${path}`).toBe(true);
      expect(invalidated(h.client, ME_QUERY_KEY), `${method} ${path} /me`).toBe(false);
      const call = fetchMock.mock.calls.find(
        ([url, init]) => String(url) === path && init?.method === method,
      );
      expect(JSON.parse(String(call?.[1]?.body))).toStrictEqual(body);
    }
  });

  it('a refused write invalidates too — a refusal may mean the screen was stale', async () => {
    routeFetch(fetchMock, {
      [`POST /api/v1/leaves/${L.aung}/approve`]: json(422, {
        code: 'leave_not_pending',
        request_id: '',
      }),
    });
    const h = harness();
    const keys = seeded(h.client);
    const { result } = renderHook(() => useApproveLeave(L.aung), h);
    await act(async () => {
      await result.current.mutateAsync({}).catch(() => undefined);
    });
    expect(invalidated(h.client, keys.detail)).toBe(true);
  });
});
