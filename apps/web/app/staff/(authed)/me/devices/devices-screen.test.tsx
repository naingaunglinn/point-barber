// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PEOPLE } from '../../../../../test/employee-fixtures';
import { renderPos, routeFetch } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';
import { mockViewport } from '../../../../../test/viewport';

// add-employee-management task 11.2 — "My devices lists the user's sign-ins and removes one" (AD-LOGIN-04 ·
// AD-NAV-07 · AD-CONF-02 · D-AUTH-05 · P1.ME.03 / 04): Ko Aung's two devices as cards and as a table, removing
// the laptop with one DELETE, removing this device after a question and then the login screen with the reason
// "This device was removed", and a 404 that reloads the list without an error dialog.
const assign = vi.hoisted(() => vi.fn());
vi.mock('../../../../../lib/session/navigate', () => ({
  navigation: { assign, open: vi.fn() },
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/me/devices',
  useSearchParams: () => new URLSearchParams(),
}));
const { DevicesScreen } = await import('./devices-screen');

const PHONE = {
  id: '0199a3f2-0000-7000-800f-000000000001',
  device_label: 'Android · Chrome',
  login_method: 2,
  ip_address: '203.0.113.10',
  created_at: '2026-10-05T09:02:00+06:30',
  last_seen_at: '2026-10-05T10:40:00+06:30',
  is_current: true,
};
const LAPTOP = {
  id: '0199a3f2-0000-7000-800f-000000000002',
  device_label: 'Windows · Chrome',
  login_method: 1,
  ip_address: '203.0.113.5',
  created_at: '2026-10-04T09:00:00+06:30',
  last_seen_at: '2026-10-05T08:15:00+06:30',
  is_current: false,
};
const LIST = 'GET /api/v1/me/sessions';

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  assign.mockReset();
  mockViewport(360);
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const deletes = () =>
  fetchMock.mock.calls.filter(([, init]) => init?.method === 'DELETE').map(([url]) => String(url));
const cardOf = (id: string) =>
  within(screen.getByTestId(`device-row-${id}`).closest('li') as HTMLElement);

describe('My devices', () => {
  it('Scenario: Two devices on a phone — a card "Android · Chrome" with This device and a card "Windows · Chrome", each with Remove', async () => {
    routeFetch(fetchMock, { [LIST]: json(200, { items: [PHONE, LAPTOP] }) });
    renderPos(<DevicesScreen />, { me: PEOPLE.aung });
    await screen.findByTestId(`device-row-${PHONE.id}`);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('My devices');
    const phone = cardOf(PHONE.id);
    expect(phone.getByText('Android · Chrome')).toBeTruthy();
    expect(phone.getByText('This device')).toBeTruthy();
    expect(phone.getByText('Email code · 203.0.113.10')).toBeTruthy();
    expect(phone.getByRole('button', { name: 'Remove' })).toBeTruthy();
    const laptop = cardOf(LAPTOP.id);
    expect(laptop.getByText('Google · 203.0.113.5')).toBeTruthy();
    expect(laptop.queryByText('This device')).toBeNull();
    expect(laptop.getByRole('button', { name: 'Remove' })).toBeTruthy();
  });

  it('on a laptop a table with the five columns, the marker and a Remove button on each row', async () => {
    mockViewport(1280);
    routeFetch(fetchMock, { [LIST]: json(200, { items: [PHONE, LAPTOP] }) });
    renderPos(<DevicesScreen />, { me: PEOPLE.aung });
    await screen.findByTestId(`device-row-${PHONE.id}`);
    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toStrictEqual([
      'Device',
      'Sign-in method',
      'IP address',
      'Signed in',
      'Last seen',
      '',
    ]);
    const row = within(screen.getByTestId(`device-row-${LAPTOP.id}`).closest('tr') as HTMLElement);
    expect(row.getAllByRole('cell').map((cell) => cell.textContent)).toStrictEqual([
      'Windows · Chrome',
      'Google',
      '203.0.113.5',
      '04/Oct/2026 9:00 AM',
      '05/Oct/2026 8:15 AM',
      'Remove',
    ]);
    expect(screen.getByTestId(`device-current-${PHONE.id}`).textContent).toBe('This device');
  });

  it('Scenario: Remove the laptop — one DELETE, no question, and the card leaves the list', async () => {
    routeFetch(fetchMock, {
      [LIST]: json(200, { items: [PHONE, LAPTOP] }),
      [`DELETE /api/v1/me/sessions/${LAPTOP.id}`]: json(204),
    });
    renderPos(<DevicesScreen />, { me: PEOPLE.aung });
    await screen.findByTestId(`device-row-${LAPTOP.id}`);
    fireEvent.click(cardOf(LAPTOP.id).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(screen.queryByTestId(`device-row-${LAPTOP.id}`)).toBeNull());
    expect(deletes()).toStrictEqual([`/api/v1/me/sessions/${LAPTOP.id}`]);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByTestId(`device-row-${PHONE.id}`)).toBeTruthy();
    expect(assign).not.toHaveBeenCalled();
  });

  it('Scenario: Remove this device — the question first, then the login screen with the reason "This device was removed"', async () => {
    routeFetch(fetchMock, {
      [LIST]: json(200, { items: [PHONE, LAPTOP] }),
      [`DELETE /api/v1/me/sessions/${PHONE.id}`]: json(204),
    });
    renderPos(<DevicesScreen />, { me: PEOPLE.aung });
    await screen.findByTestId(`device-row-${PHONE.id}`);
    fireEvent.click(cardOf(PHONE.id).getByRole('button', { name: 'Remove' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain('You will be signed out of this device now.');
    expect(deletes()).toStrictEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/login?reason=2'));
    expect(deletes()).toStrictEqual([`/api/v1/me/sessions/${PHONE.id}`]);
  });

  it('Go back keeps the device and sends nothing', async () => {
    routeFetch(fetchMock, { [LIST]: json(200, { items: [PHONE] }) });
    renderPos(<DevicesScreen />, { me: PEOPLE.aung });
    await screen.findByTestId(`device-row-${PHONE.id}`);
    fireEvent.click(cardOf(PHONE.id).getByRole('button', { name: 'Remove' }));
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Go back' }),
    );
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(deletes()).toStrictEqual([]);
    expect(assign).not.toHaveBeenCalled();
  });

  it('Scenario: A failed removal — a 404 reloads the list, the card is gone and no error is shown', async () => {
    let items = [PHONE, LAPTOP];
    routeFetch(fetchMock, {
      [LIST]: () => json(200, { items }),
      [`DELETE /api/v1/me/sessions/${LAPTOP.id}`]: () => {
        items = [PHONE];
        return json(404, problem(404, 'not_found'));
      },
    });
    renderPos(<DevicesScreen />, { me: PEOPLE.aung });
    await screen.findByTestId(`device-row-${LAPTOP.id}`);
    fireEvent.click(cardOf(LAPTOP.id).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(screen.queryByTestId(`device-row-${LAPTOP.id}`)).toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('another refusal is shown as an alert and the card stays', async () => {
    routeFetch(fetchMock, {
      [LIST]: json(200, { items: [PHONE, LAPTOP] }),
      [`DELETE /api/v1/me/sessions/${LAPTOP.id}`]: json(500, problem(500, 'internal_error')),
    });
    renderPos(<DevicesScreen />, { me: PEOPLE.aung });
    await screen.findByTestId(`device-row-${LAPTOP.id}`);
    fireEvent.click(cardOf(LAPTOP.id).getByRole('button', { name: 'Remove' }));
    await screen.findByRole('alert');
    expect(screen.getByTestId(`device-row-${LAPTOP.id}`)).toBeTruthy();
  });

  it('a failed load shows the error state with Retry', async () => {
    let answer = json(500, problem(500, 'internal_error'));
    routeFetch(fetchMock, { [LIST]: () => answer });
    renderPos(<DevicesScreen />, { me: PEOPLE.aung });
    const retry = await screen.findByRole('button', { name: 'Retry' });
    answer = json(200, { items: [PHONE] });
    fireEvent.click(retry);
    await screen.findByTestId(`device-row-${PHONE.id}`);
  });

  it('needs no permission: Ko Aung, who holds no employee code, is not refused', async () => {
    routeFetch(fetchMock, { [LIST]: json(200, { items: [PHONE] }) });
    renderPos(<DevicesScreen />, { me: PEOPLE.aung });
    await screen.findByTestId('devices-list');
    expect(screen.queryByTestId('refused-page')).toBeNull();
  });
});
