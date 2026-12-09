import { QueryClient } from '@tanstack/react-query';
import type { RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { vi } from 'vitest';

import type { Locale } from '@point/i18n';
import type { MeResponse } from '@point/shared';
import { UnsavedChangesProvider } from '@point/ui';

import { InboxCountsProvider } from '../lib/inbox/counts';
import type { RealtimeClient } from '../lib/realtime/client';
import { RealtimeProvider } from '../lib/realtime/provider';
import { BranchProvider, startBranchOf } from '../lib/session/branch';
import { GrantsProvider } from '../lib/session/grants';
import { ME_QUERY_KEY } from '../lib/session/use-me';
import { IDS, meOf } from './pos-fixtures';
import { json, renderStaff } from './render';
import { isLenient, unroutedError } from './unrouted';

// add-walkin-visit-checkout — a POS screen as the signed-in area frames it: `/me` already in the cache,
// its grants (the session layer's GrantsProvider), the branch context of the chip, and a fetch answered by route (`'POST /api/v1/visits'`). An unrouted
// call throws, naming the URL, and fails the test (test/unrouted.ts): a test names every request the screen makes.

export type Route =
  Response | ((init: RequestInit | undefined, url: string) => Response | Promise<Response>);

export function routeFetch(
  fetchMock: ReturnType<typeof vi.fn<typeof fetch>>,
  routes: Record<string, Route>,
) {
  fetchMock.mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const route = routes[`${method} ${url}`];
    if (route === undefined) {
      if (isLenient()) return json(404, { code: 'not_found', request_id: '' });
      throw unroutedError(method, url);
    }
    return typeof route === 'function' ? route(init, url) : route.clone();
  });
}

export function renderPos(
  ui: ReactElement,
  {
    me = meOf(),
    branchId = IDS.B3,
    locale = 'en',
    now,
    realtime,
  }: {
    readonly me?: MeResponse;
    readonly branchId?: string;
    readonly locale?: Locale;
    /** The fixed clock of the render; the fixture day 10:42 AM unless given. */
    readonly now?: string;
    /** A fake realtime client: the page's one socket, mounted as `SessionLayer` mounts it. */
    readonly realtime?: RealtimeClient;
  } = {},
): RenderResult & { readonly client: QueryClient } {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(ME_QUERY_KEY, me);
  return renderStaff(
    <GrantsProvider me={me}>
      <BranchProvider
        value={{ branchId, setBranchId: () => undefined, startBranch: startBranchOf(me, branchId) }}
      >
        {/* The guard of the signed-in area (add-unsaved-changes-guard design D2), as SessionLayer mounts it. */}
        <UnsavedChangesProvider>
          {/* The counts of the approvals tabs, as SessionLayer mounts them (add-notifications-inbox D12). */}
          {realtime === undefined ? (
            <InboxCountsProvider>{ui}</InboxCountsProvider>
          ) : (
            <RealtimeProvider createClient={() => realtime}>
              <InboxCountsProvider>{ui}</InboxCountsProvider>
            </RealtimeProvider>
          )}
        </UnsavedChangesProvider>
      </BranchProvider>
    </GrantsProvider>,
    { client, locale, ...(now === undefined ? {} : { now }) },
  );
}
