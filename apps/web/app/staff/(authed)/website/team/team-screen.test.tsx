// @vitest-environment jsdom
import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MeResponse } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import { renderPos, routeFetch } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';
import { koAung, kyawZin, koMin, maHnin, teamProfile } from '../../../../../test/website-fixtures';

// add-website-management task 8.1 — spec "Team, services, company info and booking QR screens reuse their owners'
// forms" (AD-WEB-02 · P8.WEB.09): photo, name, On the website / Not shown, specialty, rating with its caption,
// today's branches and *Edit profile* / *Rate* by `actions`, linking to the employee page.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => '/website/team',
  useSearchParams: () => new URLSearchParams(),
}));
const { TeamScreen } = await import('./team-screen');

const TEAM = 'GET /api/v1/website/team';
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function open(me: MeResponse, items = [teamProfile(), koMin()], locale: 'en' | 'my' = 'en') {
  routeFetch(fetchMock, { [TEAM]: json(200, { items }) });
  return renderPos(<TeamScreen />, { me, locale });
}

describe('the team screen', () => {
  it("Scenario: Ko Aung's row — shown, specialty, rating 4.5 with its caption, today at B3", async () => {
    open(kyawZin());
    const row = await screen.findByTestId('team-row-E003');
    expect(within(row).getByText('Ko Aung')).toBeTruthy();
    expect(within(row).getByTestId('team-status').textContent).toBe('On the website');
    expect(within(row).getByText('Haircuts')).toBeTruthy();
    expect(within(row).getByTestId('team-rating').textContent).toBe('4.5');
    expect(within(row).getByText('Point rating')).toBeTruthy();
    expect(within(row).getByTestId('team-today').textContent).toBe('Today at B3');
  });

  it('Scenario: A barber who is not shown — Not shown and an Edit profile link to the employee page', async () => {
    open(kyawZin());
    const row = await screen.findByTestId('team-row-E004');
    expect(within(row).getByTestId('team-status').textContent).toBe('Not shown');
    expect(within(row).queryByTestId('team-rating')).toBeNull();
    expect(within(row).getByTestId('team-today').textContent).toBe('Not at a branch today');
    expect(within(row).getByRole('link', { name: 'Edit profile' }).getAttribute('href')).toBe(
      `/employees/${FIXTURE_IDS.employees.E004}`,
    );
  });

  it("Edit profile and Rate show by the row's own actions", async () => {
    open(kyawZin(), [
      teamProfile({ actions: { can_edit_profile: true, can_rate: false } }),
      koMin({ actions: { can_edit_profile: false, can_rate: true } }),
    ]);
    const aung = await screen.findByTestId('team-row-E003');
    expect(within(aung).getByRole('link', { name: 'Edit profile' })).toBeTruthy();
    expect(within(aung).queryByRole('link', { name: 'Rate' })).toBeNull();
    const min = screen.getByTestId('team-row-E004');
    expect(within(min).queryByRole('link', { name: 'Edit profile' })).toBeNull();
    expect(within(min).getByRole('link', { name: 'Rate' }).getAttribute('href')).toBe(
      `/employees/${FIXTURE_IDS.employees.E004}`,
    );
  });

  it('Scenario: Barbers switched off — every row says Not shown', async () => {
    open(kyawZin(), [teamProfile({ shown_on_site: false }), koMin()]);
    const rows = await screen.findAllByTestId('team-status');
    expect(rows.map((row) => row.textContent)).toStrictEqual(['Not shown', 'Not shown']);
  });

  it('no phone, e-mail or note is on the screen', async () => {
    open(kyawZin());
    await screen.findByTestId('team-row-E003');
    expect(screen.getByTestId('team-list').textContent).not.toMatch(/\d{2} \d{3} \d{3}|@/);
  });

  it('in Myanmar the same row reads in Myanmar', async () => {
    open(kyawZin(), undefined, 'my');
    const row = await screen.findByTestId('team-row-E003');
    expect(within(row).getByText('ကိုအောင်')).toBeTruthy();
    expect(within(row).getByTestId('team-status').textContent).toBe('Website မှာ ပြထားသည်');
    expect(within(row).getByText('ဆံပင်ညှပ်')).toBeTruthy();
  });

  it('a manager of B3 sees the list too', async () => {
    open(maHnin());
    expect(await screen.findByTestId('team-row-E003')).toBeTruthy();
  });
});

describe('the states', () => {
  it('a user with no website code gets the no-access page and asks for nothing', async () => {
    open(koAung());
    expect(await screen.findByTestId('refused-page')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalledWith(
      expect.stringContaining('/website/team'),
      expect.anything(),
    );
  });

  it('loading — a skeleton', async () => {
    routeFetch(fetchMock, { [TEAM]: () => new Promise<Response>(() => undefined) });
    renderPos(<TeamScreen />, { me: kyawZin() });
    expect(await screen.findByTestId('team-loading')).toBeTruthy();
  });

  it('a failed first load — the error state with Retry', async () => {
    let calls = 0;
    routeFetch(fetchMock, {
      [TEAM]: () =>
        ++calls === 1
          ? json(500, problem(500, 'internal_error'))
          : json(200, { items: [teamProfile()] }),
    });
    renderPos(<TeamScreen />, { me: kyawZin() });
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByTestId('team-row-E003')).toBeTruthy();
  });

  it('no employee — the empty state', async () => {
    open(kyawZin(), []);
    expect(await screen.findByText('There are no active employees.')).toBeTruthy();
  });
});
