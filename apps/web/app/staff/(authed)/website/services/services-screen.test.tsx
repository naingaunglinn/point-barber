// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FIXTURE_IDS } from '@point/shared/testing';
import { ALL_BRANCHES } from '@point/ui';

import { renderPos, routeFetch } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';
import { SERVICES, SERVICE_PEOPLE } from '../../../../../test/service-fixtures';
import { service } from '../../../../../test/service-fixtures';
import { mockViewport } from '../../../../../test/viewport';

// add-website-management task 8.2 — spec "Team, services, company info and booking QR screens reuse their owners'
// forms" (AD-WEB-02 · P2.SVC.04): the services with their *On the website* state, each linking to the Website tab
// of its service page (`add-service-catalogue` AD-SVC-02).
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => '/website/services',
  useSearchParams: () => new URLSearchParams(),
}));
const { WebsiteServicesScreen } = await import('./services-screen');

const LIST = 'GET /api/v1/services?limit=25&status=0&status=1';
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(1280);
});
afterEach(() => {
  // Unmount first: `useMinWidth` calls `window.matchMedia` in every passive effect, and a render still pending here
  // must not meet the stub already removed (CI: "matchMedia is not a function").
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const page = (items: readonly object[], next_cursor: string | null = null) =>
  json(200, { items, next_cursor, total: null });

const HIDDEN = service(FIXTURE_IDS.services.HAIR_WASH, {
  name_mm: 'ခေါင်းလျှော်',
  name_en: 'Hair wash',
  sort_order: 3,
  show_on_website: false,
});

function open(items: readonly object[], me = SERVICE_PEOPLE.kyawZin, locale: 'en' | 'my' = 'en') {
  routeFetch(fetchMock, { [LIST]: page(items) });
  return renderPos(<WebsiteServicesScreen />, { me, locale, branchId: ALL_BRANCHES });
}

describe('Website › Services on the website', () => {
  it('Scenario: the services with their On the website state, each linking to its Website tab', async () => {
    open([SERVICES.haircut, SERVICES.shave, HIDDEN]);
    const haircut = await screen.findByTestId(`website-service-${SERVICES.haircut.id}`);
    expect(within(haircut).getByTestId('website-service-state').textContent).toBe('On the website');
    expect(within(haircut).getByRole('link', { name: 'Haircut' }).getAttribute('href')).toBe(
      `/settings/services/${SERVICES.haircut.id}/website`,
    );
    const wash = screen.getByTestId(`website-service-${HIDDEN.id}`);
    expect(within(wash).getByTestId('website-service-state').textContent).toBe('Not shown');
    expect(
      screen.getAllByTestId(/^website-service-[0-9a-f-]{36}$/).map((row) => row.textContent),
    ).toHaveLength(3);
  });

  it('in Myanmar the names and the states read in Myanmar', async () => {
    open([SERVICES.haircut], SERVICE_PEOPLE.kyawZin, 'my');
    const row = await screen.findByTestId(`website-service-${SERVICES.haircut.id}`);
    expect(within(row).getByRole('link', { name: 'ဆံပင်ညှပ်' })).toBeTruthy();
    expect(within(row).getByTestId('website-service-state').textContent).toBe(
      'Website မှာ ပြထားသည်',
    );
  });

  it('a manager with service.view reads the list too', async () => {
    open([SERVICES.haircut], SERVICE_PEOPLE.hnin);
    expect(await screen.findByTestId(`website-service-${SERVICES.haircut.id}`)).toBeTruthy();
  });
});

describe('the states', () => {
  it('a user with no service code gets the no-access page and asks for nothing', async () => {
    open([SERVICES.haircut], SERVICE_PEOPLE.aung);
    expect(await screen.findByTestId('refused-page')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a failed first load — the error state with Retry', async () => {
    let calls = 0;
    routeFetch(fetchMock, {
      [LIST]: () =>
        ++calls === 1 ? json(500, problem(500, 'internal_error')) : page([SERVICES.haircut]),
    });
    renderPos(<WebsiteServicesScreen />, { me: SERVICE_PEOPLE.kyawZin, branchId: ALL_BRANCHES });
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByTestId(`website-service-${SERVICES.haircut.id}`)).toBeTruthy();
  });

  it('no service — the empty state', async () => {
    open([]);
    expect(await screen.findByText('There are no services.')).toBeTruthy();
  });
});
