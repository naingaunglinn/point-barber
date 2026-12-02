// @vitest-environment jsdom
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BranchStatus, EmployeeStatus, UserStatus, type MeResponse } from '@point/shared';

import { json, renderStaff } from '../../test/render';
import { FakeRealtimeClient } from './client';

// add-realtime-gateway tasks 6.3 and 6.5 — the provider is mounted in the session layer below
// `GrantsProvider`; notifications spec "Session events on the client": "A role change reaches the open app",
// "Signed out from another device", "Another session's event" (D-ROLE-06 · AD-PERM-03 · AD-AUTH-01).
const fake = vi.hoisted(() => ({ current: undefined as FakeRealtimeClient | undefined }));
vi.mock('./client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./client')>();
  return {
    ...actual,
    createRealtimeClient: () => {
      fake.current = new actual.FakeRealtimeClient();
      return fake.current;
    },
  };
});
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(),
}));
const assign = vi.hoisted(() => vi.fn<(url: string) => void>());
vi.mock('../session/navigate', () => ({ navigation: { assign } }));

const { SessionLayer } = await import('../session/session-layer');
const { useCan } = await import('../session/grants');

const B3 = '0199a3f2-0000-7000-8001-0000000000b3';
const KO_AUNG = '0199a3f2-0000-7000-8002-00000000e004';
const S1 = '0199a3f2-0000-7000-8004-000000000001';
const S2 = '0199a3f2-0000-7000-8004-000000000002';

function meOf(grants: MeResponse['grants']): MeResponse {
  return {
    user: {
      id: KO_AUNG,
      email: 'aung@point.test',
      status: UserStatus.ACTIVE,
      ui_language: null,
      last_login_at: '2026-10-05T09:02:00+06:30',
    },
    employee: {
      id: '0199a3f2-0000-7000-8003-00000000e004',
      employee_code: 'E004',
      name_mm: 'ကိုအောင်',
      name_en: 'Ko Aung',
      photo_url: null,
      status: EmployeeStatus.ACTIVE,
    },
    grants,
    branches_in_scope: [
      {
        id: B3,
        code: 'B3',
        name_mm: 'ပွိုင့် ၃.၀',
        name_en: 'Point 3.0',
        phone: null,
        status: BranchStatus.ACTIVE,
        is_public: true,
      },
    ],
    today_branch_id: null,
    assigned_branch_ids: [B3],
    effective: { show_own_earnings: false },
    settings: {},
    system: { maintenance: false, server_time: '2026-10-05T10:42:00+06:30', default_language: 1 },
    session: { id: S1, device_label: null, created_at: '2026-10-05T09:02:00+06:30' },
  };
}

const envelope = (event: string, data: Record<string, unknown>) => ({
  event,
  at: '2026-10-05T10:05:00+06:30',
  branch_id: null,
  entity_type: null,
  entity_id: null,
  actor_user_id: null,
  data,
});

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  assign.mockReset();
  fake.current = undefined;
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const PAGE = 'page';
const meCalls = () => fetchMock.mock.calls.filter(([url]) => url === '/api/v1/me').length;

function CanUpdate() {
  const can = useCan();
  return <p data-testid="can">{can('visit.update', { branchId: B3 }) ? 'yes' : 'no'}</p>;
}

async function openApp(answers: MeResponse[]) {
  fetchMock.mockImplementation((url) =>
    Promise.resolve(
      url === '/api/v1/me'
        ? json(200, answers.length > 1 ? answers.shift() : answers[0])
        : json(200, { items: [] }),
    ),
  );
  renderStaff(
    <SessionLayer locale="en">
      <CanUpdate />
      <p>{PAGE}</p>
    </SessionLayer>,
  );
  await screen.findByTestId('can');
}

describe('add-realtime-gateway · notifications · Session events on the client', () => {
  it('Scenario: A role change reaches the open app — session.updated loads /me once and can() turns false', async () => {
    await openApp([meOf([{ code: 'visit.update', scope_type: 2, branch_ids: [B3] }]), meOf([])]);
    expect(screen.getByTestId('can').textContent).toBe('yes');
    expect(fake.current?.connects).toBe(1);
    const before = meCalls();
    act(() => {
      fake.current?.emit(
        'session.updated',
        envelope('session.updated', { reason: 'role_changed' }),
      );
    });
    await waitFor(() => expect(screen.getByTestId('can').textContent).toBe('no'));
    expect(meCalls() - before).toBe(1);
  });

  it('Scenario: Signed out from another device — own session S1 goes to the login screen with reason 3', async () => {
    await openApp([meOf([])]);
    act(() => {
      fake.current?.emit(
        'session.revoked',
        envelope('session.revoked', { session_id: S1, revoke_reason: 3 }),
      );
    });
    expect(assign).toHaveBeenCalledWith('/login?reason=3');
    expect(fake.current?.disconnects).toBe(1);
  });

  it("Scenario: Another session's event — S2's revoke changes nothing and the socket keeps listening", async () => {
    await openApp([meOf([])]);
    const before = meCalls();
    act(() => {
      fake.current?.emit(
        'session.revoked',
        envelope('session.revoked', { session_id: S2, revoke_reason: 3 }),
      );
    });
    expect([assign.mock.calls.length, meCalls() - before, fake.current?.disconnects]).toStrictEqual(
      [0, 0, 0],
    );
  });

  it('the page opens no socket before /me has loaded (the provider sits below GrantsProvider)', async () => {
    fetchMock.mockImplementation(() => new Promise(() => undefined));
    renderStaff(
      <SessionLayer locale="en">
        <p>{PAGE}</p>
      </SessionLayer>,
    );
    expect(fake.current).toBeUndefined();
  });
});
