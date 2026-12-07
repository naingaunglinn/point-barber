// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EmployeeStatus } from '@point/shared';

import { EMPLOYEE_IDS, employeeOf } from '../../test/employee-fixtures';
import { routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';
import { employeeKeys } from './employees.keys';
import { useEmployee } from './queries';
import {
  useRemoveMySession,
  useMySessions,
  useEmployeeSessions,
  useRevokeAllSessions,
} from './sessions';
import {
  useCancelInvite,
  useCreateEmployee,
  useResendInvite,
  useSetEmployeeStatus,
  useSetPublicRating,
  useUpdateEmployee,
} from './writes';

// add-employee-management task 9.6 — the typed hooks and their cache (design D12): every write puts the
// employee it answers into the cache and invalidates `['employees']`; log out all devices loads the sessions
// and the detail's count again; removing an own device loads `['me', 'sessions']` again and leaves `['me']`
// and the employees alone.
const ID = EMPLOYEE_IDS.E004;
const AUNG = employeeOf();
const SESSION = {
  id: '0199a3f2-0000-7000-800f-000000000001',
  device_label: 'Laptop',
  login_method: 1,
  ip_address: '203.0.113.5',
  created_at: '2026-10-05T09:02:00+06:30',
  last_seen_at: '2026-10-05T10:30:00+06:30',
  is_current: true,
};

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
    list: employeeKeys.list('x'),
    detail: employeeKeys.detail(ID),
    branches: employeeKeys.branches(ID),
    sessions: employeeKeys.sessions(ID),
    mine: employeeKeys.mySessions,
    me: ['me'] as const,
  };
  for (const key of Object.values(keys)) client.setQueryData(key, {});
  return keys;
};
const invalidated = (client: QueryClient, key: readonly unknown[]) =>
  client.getQueryState(key)?.isInvalidated === true;
const requests = () =>
  fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}`);

describe('employee reads', () => {
  it('useEmployee reads the detail, and the sessions and own devices unwrap { items }', async () => {
    routeFetch(fetchMock, {
      [`GET /api/v1/employees/${ID}`]: json(200, AUNG),
      [`GET /api/v1/employees/${ID}/sessions`]: json(200, { items: [SESSION] }),
      'GET /api/v1/me/sessions': json(200, { items: [SESSION] }),
    });
    const { wrapper } = harness();
    const detail = renderHook(() => useEmployee(ID), { wrapper });
    const sessions = renderHook(() => useEmployeeSessions(ID), { wrapper });
    const mine = renderHook(() => useMySessions(), { wrapper });
    await waitFor(() => expect(detail.result.current.data?.id).toBe(ID));
    await waitFor(() => expect(sessions.result.current.data).toStrictEqual([SESSION]));
    await waitFor(() => expect(mine.result.current.data).toStrictEqual([SESSION]));
  });

  it('the sessions of an employee are not asked while the caller cannot see the tab (enabled = false)', () => {
    const { wrapper } = harness();
    renderHook(() => useEmployeeSessions(ID, false), { wrapper });
    expect(requests()).toStrictEqual([]);
  });
});

describe('employee writes invalidate the employees', () => {
  it.each([
    [
      'create',
      'POST',
      '/employees',
      () => useCreateEmployee(),
      (m: ReturnType<typeof useCreateEmployee>) =>
        m.mutateAsync({ email: 'lin@point.test', name_mm: 'ကိုလင်း' }),
    ],
    [
      'update',
      'PATCH',
      `/employees/${ID}`,
      () => useUpdateEmployee(ID),
      (m: ReturnType<typeof useUpdateEmployee>) => m.mutateAsync({ phone: '09 400 000 112' }),
    ],
    [
      'rating',
      'PUT',
      `/employees/${ID}/public-rating`,
      () => useSetPublicRating(ID),
      (m: ReturnType<typeof useSetPublicRating>) => m.mutateAsync({ public_rating: 4.5 }),
    ],
    [
      'cancel invite',
      'POST',
      `/employees/${ID}/invite/cancel`,
      () => useCancelInvite(ID),
      (m: ReturnType<typeof useCancelInvite>) => m.mutateAsync(),
    ],
  ] as const)(
    '%s: the answer goes into the detail and the list, the history and the sessions load again; `me` is left alone',
    async (_name, method, path, hook, run) => {
      routeFetch(fetchMock, {
        [`${method} /api/v1${path}`]: json(
          method === 'POST' && path === '/employees' ? 201 : 200,
          AUNG,
        ),
      });
      const { client, wrapper } = harness();
      const keys = seeded(client);
      const { result } = renderHook(() => hook(), { wrapper });
      await act(async () => {
        await run(result.current as never);
      });
      expect(client.getQueryData(keys.detail)).toStrictEqual(AUNG);
      for (const key of [keys.list, keys.branches, keys.sessions])
        expect(invalidated(client, key)).toBe(true);
      expect(invalidated(client, keys.me)).toBe(false);
      expect(invalidated(client, keys.mine)).toBe(false);
    },
  );

  it('status: the list, the detail, the history and the sessions load again; the warnings stay with the caller', async () => {
    const answer = {
      ...AUNG,
      status: EmployeeStatus.RESIGNED,
      warnings: [{ code: 'future_bookings', items: [] }],
    };
    routeFetch(fetchMock, { [`POST /api/v1/employees/${ID}/status`]: json(200, answer) });
    const { client, wrapper } = harness();
    const keys = seeded(client);
    const { result } = renderHook(() => useSetEmployeeStatus(ID), { wrapper });
    let returned;
    await act(async () => {
      returned = await result.current.mutateAsync({ status: EmployeeStatus.RESIGNED });
    });
    expect(returned).toStrictEqual(answer);
    for (const key of [keys.list, keys.detail, keys.branches, keys.sessions]) {
      expect(invalidated(client, key)).toBe(true);
    }
    expect(invalidated(client, keys.me)).toBe(false);
  });

  it('resend invite sends the request and loads the employees again', async () => {
    routeFetch(fetchMock, { [`POST /api/v1/employees/${ID}/invite/resend`]: json(202) });
    const { client, wrapper } = harness();
    const keys = seeded(client);
    const { result } = renderHook(() => useResendInvite(ID), { wrapper });
    await act(async () => {
      await result.current.mutateAsync();
    });
    expect(invalidated(client, keys.detail)).toBe(true);
  });
});

describe('device writes', () => {
  it('log out all devices loads the sessions and the detail (its count) again, not the list', async () => {
    routeFetch(fetchMock, { [`POST /api/v1/employees/${ID}/sessions/revoke-all`]: json(204) });
    const { client, wrapper } = harness();
    const keys = seeded(client);
    const { result } = renderHook(() => useRevokeAllSessions(ID), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ reason: 'lost phone' });
    });
    expect(invalidated(client, keys.sessions)).toBe(true);
    expect(invalidated(client, keys.detail)).toBe(true);
    expect(invalidated(client, keys.list)).toBe(false);
    expect(invalidated(client, keys.branches)).toBe(false);
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toStrictEqual({
      reason: 'lost phone',
    });
  });

  it('removing an own device loads the own devices again and nothing else', async () => {
    routeFetch(fetchMock, { [`DELETE /api/v1/me/sessions/${SESSION.id}`]: json(204) });
    const { client, wrapper } = harness();
    const keys = seeded(client);
    const { result } = renderHook(() => useRemoveMySession(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync(SESSION.id);
    });
    expect(invalidated(client, keys.mine)).toBe(true);
    for (const key of [keys.list, keys.detail, keys.sessions, keys.me]) {
      expect(invalidated(client, key)).toBe(false);
    }
  });
});
