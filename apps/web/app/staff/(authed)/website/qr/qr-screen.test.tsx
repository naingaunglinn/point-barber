// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MeResponse } from '@point/shared';

import { renderPos, routeFetch } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';
import {
  koAung,
  kyawZin,
  maHnin,
  managerOverview,
  overviewOf,
  qrOf,
} from '../../../../../test/website-fixtures';
import { BRANCH_IDS } from '../../../../../test/branch-fixtures';

// add-website-management task 8.4 — spec "The booking QR gives the branch booking link built from the site origin"
// and "Team, services, company info and booking QR screens …" (AD-QR-01 · P8.WEB.11): one card per branch of the
// grant, with the code drawn in the browser, `display_url`, *Copy link* with *Copied*, and the hidden-branch note.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => '/website/qr',
  useSearchParams: () => new URLSearchParams(),
}));
const { QrScreen } = await import('./qr-screen');

const OVERVIEW = 'GET /api/v1/website';
const qrRoute = (code: 'B1' | 'B2' | 'B3') => `GET /api/v1/website/booking-qr/${BRANCH_IDS[code]}`;
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function open(me: MeResponse, overview = overviewOf(), routes = {}, locale: 'en' | 'my' = 'en') {
  routeFetch(fetchMock, {
    [OVERVIEW]: json(200, overview),
    [qrRoute('B1')]: json(200, qrOf('B1')),
    [qrRoute('B2')]: json(200, qrOf('B2', { is_public: false })),
    [qrRoute('B3')]: json(200, qrOf('B3')),
    ...routes,
  });
  return renderPos(<QrScreen />, { me, locale });
}

describe('the booking QR screen', () => {
  it("Scenario: B3's card — the code, display_url and Copy link", async () => {
    open(maHnin(), managerOverview());
    const card = await screen.findByTestId('qr-card-B3');
    expect(within(card).getByText('B3')).toBeTruthy();
    expect(await within(card).findByTestId('qr-code')).toBeTruthy();
    expect(within(card).getByTestId('qr-display-url').textContent).toBe(
      'point.test/book?branch=B3',
    );
    expect(within(card).getByRole('button', { name: 'Copy link' })).toBeTruthy();
    expect(screen.queryByTestId('qr-card-B1')).toBeNull();
  });

  it('Scenario: The code on screen — Copy link puts the address on the clipboard and says Copied', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    open(maHnin(), managerOverview());
    const card = await screen.findByTestId('qr-card-B3');
    fireEvent.click(await within(card).findByRole('button', { name: 'Copy link' }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith('https://point.test/book?branch=B3'),
    );
    expect(await within(card).findByRole('button', { name: 'Copied' })).toBeTruthy();
  });

  it('the code encodes the booking link, drawn as an svg', async () => {
    open(maHnin(), managerOverview());
    const card = await screen.findByTestId('qr-card-B3');
    const code = await within(card).findByTestId('qr-code');
    expect(code.tagName.toLowerCase()).toBe('svg');
    expect(code.getAttribute('aria-label')).toBe('QR code of the booking link of Point 3.0');
  });

  it('Scenario: A hidden branch — the note says the link still works', async () => {
    open(kyawZin());
    const card = await screen.findByTestId('qr-card-B2');
    expect(await within(card).findByTestId('qr-hidden-note')).toBeTruthy();
    expect(within(card).getByTestId('qr-hidden-note').textContent).toBe(
      'Hidden from the website — the link still works',
    );
    expect(within(screen.getByTestId('qr-card-B3')).queryByTestId('qr-hidden-note')).toBeNull();
  });

  it("the admin's screen has one card per branch of the grant", async () => {
    open(kyawZin());
    await screen.findByTestId('qr-card-B1');
    expect(screen.getByTestId('qr-cards').children).toHaveLength(3);
  });

  it('in Myanmar the card reads in Myanmar', async () => {
    open(maHnin(), managerOverview(), {}, 'my');
    const card = await screen.findByTestId('qr-card-B3');
    expect(await within(card).findByRole('button', { name: 'Link ကူးမည်' })).toBeTruthy();
  });
});

describe('the states', () => {
  it('a user with no website code gets the no-access page', async () => {
    open(koAung());
    expect(await screen.findByTestId('refused-page')).toBeTruthy();
  });

  it('a card whose QR answer failed shows its own error with Retry; the others stay', async () => {
    let calls = 0;
    open(kyawZin(), overviewOf(), {
      [qrRoute('B1')]: () =>
        ++calls === 1 ? json(500, problem(500, 'internal_error')) : json(200, qrOf('B1')),
    });
    const card = await screen.findByTestId('qr-card-B1');
    fireEvent.click(await within(card).findByRole('button', { name: 'Retry' }));
    expect(await within(card).findByTestId('qr-code')).toBeTruthy();
    expect(await within(screen.getByTestId('qr-card-B3')).findByTestId('qr-code')).toBeTruthy();
  });

  it('a failed overview — the error state with Retry', async () => {
    let calls = 0;
    open(kyawZin(), overviewOf(), {
      [OVERVIEW]: () =>
        ++calls === 1 ? json(500, problem(500, 'internal_error')) : json(200, overviewOf()),
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByTestId('qr-card-B1')).toBeTruthy();
  });

  it('no branch in the grant — the empty state', async () => {
    open(kyawZin(), overviewOf({ branches: [] }));
    expect(await screen.findByText('There are no branches to show.')).toBeTruthy();
  });
});
