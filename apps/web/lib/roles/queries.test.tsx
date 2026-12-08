// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { json } from '../../test/render';
import { PERMISSIONS, ROLES } from '../../test/fixtures/roles';
import { roleKeys } from './roles.keys';
import { usePermissions, useRole, useRoles } from './queries';

// add-role-permission-matrix task 7.1 — the typed hooks and the query keys of design D9: a list with and without the
// archived roles never share a cache entry, a role has its own key, the catalogue has one key; a write invalidates
// `roles.all`, which is the prefix of every role key.
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    client,
    wrap: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  };
}
const requested = () => fetchMock.mock.calls.map(([url]) => String(url));

describe('role query keys', () => {
  it('every role key starts with `roles`, the catalogue has its own key', () => {
    expect(roleKeys.list(false)).toStrictEqual(['roles', 'list', { archived: false }]);
    expect(roleKeys.list(true)).not.toStrictEqual(roleKeys.list(false));
    expect(roleKeys.detail('x')).toStrictEqual(['roles', 'x']);
    for (const key of [roleKeys.list(true), roleKeys.detail('x')]) {
      expect(key.slice(0, roleKeys.all.length)).toStrictEqual([...roleKeys.all]);
    }
    expect(roleKeys.permissions).toStrictEqual(['permissions']);
  });
});

describe('the role hooks', () => {
  it('useRoles asks for the archived roles only when told and answers the items', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(json(200, { items: [ROLES.admin] })));
    const { wrap, client } = wrapper();
    const plain = renderHook(() => useRoles(false), { wrapper: wrap });
    await waitFor(() => expect(plain.result.current.data).toHaveLength(1));
    const archived = renderHook(() => useRoles(true), { wrapper: wrap });
    await waitFor(() => expect(archived.result.current.data).toHaveLength(1));
    expect(requested()).toStrictEqual(['/api/v1/roles', '/api/v1/roles?include_archived=true']);
    // one write invalidates both lists
    await client.invalidateQueries({ queryKey: roleKeys.all });
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(4));
  });

  it('useRole reads one role and usePermissions the catalogue', async () => {
    fetchMock.mockImplementation((url) =>
      Promise.resolve(
        String(url).endsWith('/permissions')
          ? json(200, { items: PERMISSIONS })
          : json(200, ROLES.manager),
      ),
    );
    const { wrap } = wrapper();
    const role = renderHook(() => useRole(ROLES.manager.id), { wrapper: wrap });
    const permissions = renderHook(() => usePermissions(), { wrapper: wrap });
    await waitFor(() => expect(role.result.current.data?.name_en).toBe('Manager'));
    await waitFor(() => expect(permissions.result.current.data).toHaveLength(PERMISSIONS.length));
    expect(requested()).toContain(`/api/v1/roles/${ROLES.manager.id}`);
    expect(requested()).toContain('/api/v1/permissions');
  });
});
