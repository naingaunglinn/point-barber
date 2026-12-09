// @vitest-environment jsdom
import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MA_HNIN } from '../../test/dashboard-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';
import { useApprovalsTotal } from './approvals-total';
import '../inbox/tabs';

// add-dashboards task 3.5 — the Approvals badge reads `total` of `GET /v1/approvals/counts` (owner DS9 ★): one request, 0 (no
// badge) while it loads, no request for a user with no visible tab.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/today',
  useSearchParams: () => new URLSearchParams(),
}));

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Total() {
  return <p data-testid="total">{useApprovalsTotal()}</p>;
}

describe('the approvals total', () => {
  it('Scenario: Ma Hnin — the badge is the `total` of the counts, not the sum of the tabs', async () => {
    routeFetch(fetchMock, {
      'GET /api/v1/approvals/counts': json(200, {
        total: 3,
        items: [{ type: 'leave', count: 3, link: { path: '/approvals', query: { tab: 'leave' } } }],
      }),
      'GET /api/v1/leave-requests?status=1&limit=1': json(200, {
        items: [],
        next_cursor: null,
        total: 99,
      }),
    });
    renderPos(<Total />, { me: MA_HNIN });
    expect(screen.getByTestId('total').textContent).toBe('0');
    await waitFor(() => expect(screen.getByTestId('total').textContent).toBe('3'));
  });

  it('Scenario: No visible tab — no request', async () => {
    routeFetch(fetchMock, {});
    renderPos(<Total />, { me: { ...MA_HNIN, grants: [] } });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByTestId('total').textContent).toBe('0');
    expect(fetchMock.mock.calls.map(([url]) => String(url))).not.toContain(
      '/api/v1/approvals/counts',
    );
  });
});
