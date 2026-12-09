// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PERMISSIONS, ROLES, ROLE_PEOPLE } from '../../../../../test/fixtures/roles';
import { renderPos, routeFetch } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/roles/id',
  useSearchParams: () => new URLSearchParams(),
}));
const { RoleScreen } = await import('./role-screen');

// add-role-permission-matrix task 8.7 — the page /roles/[id] (design D9 · AD-STATE-01 … 04 · AD-PERM-02): the role and
// the catalogue load together and the editor shows; a user with no role code gets the forbidden page and no request;
// an unknown id is the not-found page; a failed load shows the error state with Retry; the skeleton shows meanwhile.
const ROLE = `GET /api/v1/roles/${ROLES.manager.id}`;
const CATALOGUE = 'GET /api/v1/permissions';
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('The role page', () => {
  it('Scenario: the admin opens Manager — the editor with the matrix and Save', async () => {
    routeFetch(fetchMock, {
      [ROLE]: json(200, ROLES.manager),
      [CATALOGUE]: json(200, { items: PERMISSIONS }),
    });
    renderPos(<RoleScreen id={ROLES.manager.id} />, { me: ROLE_PEOPLE.kyawZin });
    expect(screen.getByTestId('role-skeleton')).toBeTruthy();
    await screen.findByTestId('role-editor');
    expect(screen.getByTestId('role-save')).toBeTruthy();
    expect(screen.getByTestId('role-matrix')).toBeTruthy();
  });

  it('Scenario: Ma Hnin opens Manager — read-only, no Save and no Archive', async () => {
    routeFetch(fetchMock, {
      [ROLE]: json(200, ROLES.manager),
      [CATALOGUE]: json(200, { items: PERMISSIONS }),
    });
    renderPos(<RoleScreen id={ROLES.manager.id} />, { me: ROLE_PEOPLE.hnin });
    await screen.findByTestId('role-editor');
    expect(screen.queryByTestId('role-save')).toBeNull();
    expect(screen.queryByTestId('role-menu')).toBeNull();
  });

  it('Scenario: Ko Aung has no role code — the forbidden page, and no request', () => {
    renderPos(<RoleScreen id={ROLES.manager.id} />, { me: ROLE_PEOPLE.aung });
    expect(screen.getByTestId('refused-page')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('an unknown id is the not-found page', async () => {
    routeFetch(fetchMock, {
      [ROLE]: json(404, problem(404, 'not_found')),
      [CATALOGUE]: json(200, { items: PERMISSIONS }),
    });
    renderPos(<RoleScreen id={ROLES.manager.id} />, { me: ROLE_PEOPLE.kyawZin });
    expect(await screen.findByTestId('refused-page')).toBeTruthy();
  });

  it('a failed load shows the error state with Retry, and Retry loads again', async () => {
    let answer = json(500, problem(500, 'internal'));
    fetchMock.mockImplementation((input) =>
      Promise.resolve(
        String(input).endsWith('/permissions') ? json(200, { items: PERMISSIONS }) : answer.clone(),
      ),
    );
    renderPos(<RoleScreen id={ROLES.manager.id} />, { me: ROLE_PEOPLE.kyawZin });
    const retry = await screen.findByText('Retry');
    answer = json(200, ROLES.manager);
    fireEvent.click(retry);
    await screen.findByTestId('role-editor');
  });
});
