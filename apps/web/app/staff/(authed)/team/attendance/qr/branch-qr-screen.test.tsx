// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { encode } from 'uqr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { B3_TOKEN, QR_PEOPLE, qrOf } from '../../../../../../test/attendance-fixtures';
import { IDS } from '../../../../../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../../../../../test/pos-render';
import { B1 } from '../../../../../../test/schedule-fixtures';
import { json, problem } from '../../../../../../test/render';

// add-attendance-clock task 6.2 (spec "Branch QR shows the active code, its history and the two actions" ·
// AD-QR-02 · AD-CONF-01 · AD-PERM-02 · P5.QR.01–03 · AC-S3): the drawn code under "STAFF ATTENDANCE — not for
// customers" with Point 3.0 and the issue date, the history, Regenerate with the AD-QR-02 confirmation, Revoke
// with the optional reason, actions by code (Ma Hnin: no Revoke), the empty state with Issue code, nothing stored.
vi.mock('next/dynamic', async () => ({
  default: (await import('../../../../../../test/dynamic-mock')).dynamicForTests,
}));
const search = vi.hoisted(() => ({ query: '' }));
const replace = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace, refresh: vi.fn() }),
  usePathname: () => '/team/attendance/qr',
  useSearchParams: () => new URLSearchParams(search.query),
}));
const { BranchQrScreen } = await import('./branch-qr-screen');

const B3_QR = `GET /api/v1/branches/${IDS.B3}/attendance-qr`;
const B3_ISSUE = `POST /api/v1/branches/${IDS.B3}/attendance-qr`;
const B3_REVOKE = `POST /api/v1/branches/${IDS.B3}/attendance-qr/revoke`;
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  replace.mockReset();
  search.query = '';
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const dialogButton = async (name: string) =>
  within(await screen.findByRole('alertdialog')).getByRole('button', { name });

describe('add-attendance-clock · Branch QR', () => {
  it('Scenario: Ma Hnin reads B3 — the code drawn from the poster address under the staff header', async () => {
    routeFetch(fetchMock, { [B3_QR]: json(200, qrOf()) });
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    renderPos(<BranchQrScreen />, { me: QR_PEOPLE.hnin });
    const card = await screen.findByTestId('qr-card');
    expect(card.textContent).toContain('STAFF ATTENDANCE — not for customers');
    expect(screen.getByTestId('qr-card-branch').textContent).toBe('Point 3.0');
    expect(screen.getByTestId('qr-card-issued').textContent).toBe(
      'Issued 01/Oct/2026 by U Kyaw Zin',
    );
    // The drawing is the encoder's matrix of the poster address — not of the bare token.
    const drawn = await screen.findByTestId('qr-code');
    const { size, data } = encode('https://app.point.test/clock?t=' + B3_TOKEN, {
      ecc: 'M',
      border: 0,
    });
    expect(drawn.getAttribute('viewBox')).toBe(`0 0 ${size + 8} ${size + 8}`);
    expect(drawn.querySelector('path')?.getAttribute('d')?.split('M').length).toBe(
      data.flat().filter(Boolean).length + 1,
    );
    expect(drawn.getAttribute('role')).toBe('img');
    expect(setItem).not.toHaveBeenCalled();
    expect(window.localStorage.length + window.sessionStorage.length).toBe(0);
    expect(screen.getByTestId('qr-history').textContent).toContain(
      'Issued 01/Oct/2026 by U Kyaw Zin',
    );
  });

  it('Scenario: Ma Hnin regenerates — the confirmation, the new code, the old one revoked by her; no Revoke for her', async () => {
    routeFetch(fetchMock, {
      [B3_QR]: json(200, qrOf()),
      [B3_ISSUE]: json(201, qrOf({ revoked: true })),
    });
    renderPos(<BranchQrScreen />, { me: QR_PEOPLE.hnin });
    await screen.findByTestId('qr-card');
    expect(screen.queryByTestId('qr-revoke')).toBeNull();
    fireEvent.click(screen.getByTestId('qr-regenerate'));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain('If this code is replaced, the old one stops working.');
    fireEvent.click(await dialogButton('Regenerate'));
    await waitFor(() => expect(screen.getAllByTestId('qr-history-entry')).toHaveLength(2));
    expect(screen.getByTestId('qr-history').textContent).toContain(
      'Revoked 05/Oct/2026 by Ma Hnin',
    );
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
  });

  it('Scenario: Going back from the confirmation changes nothing', async () => {
    routeFetch(fetchMock, { [B3_QR]: json(200, qrOf()) });
    renderPos(<BranchQrScreen />, { me: QR_PEOPLE.hnin });
    await screen.findByTestId('qr-card');
    fireEvent.click(screen.getByTestId('qr-regenerate'));
    fireEvent.click(await dialogButton('Go back'));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0);
  });

  it('Scenario: U Kyaw Zin revokes with a reason — the code disappears and the empty state offers Issue code', async () => {
    routeFetch(fetchMock, {
      [B3_QR]: json(200, qrOf()),
      [B3_REVOKE]: json(200, qrOf({ active: false })),
    });
    renderPos(<BranchQrScreen />, { me: QR_PEOPLE.kyawZin });
    await screen.findByTestId('qr-card');
    fireEvent.click(screen.getByTestId('qr-revoke'));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain(
      "Revoke this code? Staff can't clock in at Point 3.0 until a new code is issued.",
    );
    fireEvent.change(within(dialog).getByLabelText('Note'), { target: { value: 'Poster stolen' } });
    fireEvent.click(await dialogButton('Revoke'));
    expect(await screen.findByText('No code for this branch yet.')).toBeTruthy();
    expect(screen.queryByTestId('qr-card')).toBeNull();
    const [, init] = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/revoke')) ?? [];
    expect(JSON.parse(String(init?.body))).toStrictEqual({ reason: 'Poster stolen' });
  });

  it('Scenario: The reason is optional — an empty note sends none', async () => {
    routeFetch(fetchMock, {
      [B3_QR]: json(200, qrOf()),
      [B3_REVOKE]: json(200, qrOf({ active: false })),
    });
    renderPos(<BranchQrScreen />, { me: QR_PEOPLE.kyawZin });
    await screen.findByTestId('qr-card');
    fireEvent.click(screen.getByTestId('qr-revoke'));
    fireEvent.click(await dialogButton('Revoke'));
    await screen.findByText('No code for this branch yet.');
    const [, init] = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/revoke')) ?? [];
    expect(JSON.parse(String(init?.body))).toStrictEqual({});
  });

  it('Scenario: No active code — the empty state with Issue code, which issues the first code', async () => {
    search.query = 'branch=B1';
    routeFetch(fetchMock, {
      [`GET /api/v1/branches/${B1}/attendance-qr`]: json(200, qrOf({ active: false })),
      [`POST /api/v1/branches/${B1}/attendance-qr`]: json(201, qrOf()),
    });
    renderPos(<BranchQrScreen />, { me: QR_PEOPLE.kyawZin });
    expect(await screen.findByText('No code for this branch yet.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Issue code' }));
    expect(await screen.findByTestId('qr-card')).toBeTruthy();
    expect(screen.getByTestId('qr-card-branch').textContent).toBe('Point 1.0');
  });

  it('Scenario: A caller who may not issue sees the empty state without Issue code', async () => {
    routeFetch(fetchMock, { [B3_QR]: json(200, qrOf({ active: false })) });
    renderPos(<BranchQrScreen />, {
      me: {
        ...QR_PEOPLE.hnin,
        grants: QR_PEOPLE.hnin.grants.filter((grant) => grant.code === 'attendance_qr.view'),
      },
    });
    await screen.findByText('No code for this branch yet.');
    expect(screen.queryByRole('button', { name: 'Issue code' })).toBeNull();
  });

  it('Scenario: The branch switch keeps the branch in the address', async () => {
    routeFetch(fetchMock, { [B3_QR]: json(200, qrOf()) });
    renderPos(<BranchQrScreen />, { me: QR_PEOPLE.kyawZin });
    await screen.findByTestId('qr-card');
    fireEvent.click(screen.getByTestId('qr-branch-B1'));
    expect(replace).toHaveBeenCalledWith('/team/attendance/qr?branch=B1');
  });

  it('Scenario: A Barber without a code — the 403 page, nothing is read', () => {
    routeFetch(fetchMock, {});
    renderPos(<BranchQrScreen />, { me: QR_PEOPLE.aung });
    expect(screen.getByTestId('refused-page')).toBeTruthy();
    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).includes('attendance-qr')),
    ).toHaveLength(0);
  });

  it('Scenario: A branch the API answers 404 for — the 404 page', async () => {
    routeFetch(fetchMock, { [B3_QR]: json(404, problem(404, 'not_found')) });
    renderPos(<BranchQrScreen />, { me: QR_PEOPLE.hnin });
    expect(await screen.findByTestId('refused-page')).toBeTruthy();
  });

  it("Scenario: Another branch's manager opens B3's address — the not-found page, never his own branch's code", async () => {
    search.query = 'branch=B3';
    routeFetch(fetchMock, { [`GET /api/v1/branches/${B1}/attendance-qr`]: json(200, qrOf()) });
    renderPos(<BranchQrScreen />, { me: QR_PEOPLE.zaw });
    expect((await screen.findByTestId('refused-page')).textContent).toContain(
      "This item doesn't exist or was archived.",
    );
    expect(screen.queryByTestId('qr-card')).toBeNull();
    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).includes('attendance-qr')),
    ).toHaveLength(0);
  });

  it("Scenario: The header chip's ?branch=all names no branch — the header branch's screen, not the not-found page", async () => {
    search.query = 'branch=all';
    routeFetch(fetchMock, { [B3_QR]: json(200, qrOf()) });
    renderPos(<BranchQrScreen />, { me: QR_PEOPLE.kyawZin });
    expect(await screen.findByTestId('qr-card')).toBeTruthy();
    expect(screen.queryByTestId('refused-page')).toBeNull();
  });

  it('Scenario: A refused regenerate shows its text and keeps the page', async () => {
    routeFetch(fetchMock, {
      [B3_QR]: json(200, qrOf()),
      [B3_ISSUE]: json(403, problem(403, 'forbidden')),
    });
    renderPos(<BranchQrScreen />, { me: QR_PEOPLE.hnin });
    await screen.findByTestId('qr-card');
    fireEvent.click(screen.getByTestId('qr-regenerate'));
    fireEvent.click(await dialogButton('Regenerate'));
    expect((await screen.findByTestId('qr-failure')).textContent).not.toBe('');
    expect(screen.getByTestId('qr-card')).toBeTruthy();
  });
});
