// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { json, problem, renderStaff } from '../../../../../test/render';
import { ConfirmScreen } from './confirm-screen';

// add-android-shell — the confirm page of the installed iPhone app (owner A+B, 08/Dec/2026; ADR-005
// Amendment · P1.AUTH.04 / 07): the question with the device, Continue and Cancel, each posting once.
const fetchMock = vi.fn<typeof fetch>();
const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
const bodyOf = (call: number) => JSON.parse(String(posts()[call]?.[1]?.body)) as unknown;

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('add-android-shell · auth · The installed iPhone app’s sign-in is confirmed in the browser before a session exists', () => {
  it('Scenario: The question names the device of this browser and nothing is sent yet', () => {
    renderStaff(<ConfirmScreen device="Windows · Chrome" />);
    expect(screen.getByTestId('confirm-title').textContent).toBe(
      'Sign in to the Point app on Windows · Chrome? Continue only if you just tapped Continue with Google in the app.',
    );
    expect(screen.getByTestId('confirm-continue').textContent).toBe('Continue');
    expect(screen.getByTestId('confirm-cancel').textContent).toBe('Cancel');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows the Myanmar texts with the Myanmar language', () => {
    renderStaff(<ConfirmScreen device={undefined} />, { locale: 'my' });
    expect(screen.getByTestId('confirm-title').textContent).toContain('ဒီစက်');
    expect(screen.getByTestId('confirm-continue').textContent).toBe('ဆက်လုပ်မည်');
  });

  it('shows the device as text, never as markup, and cuts a long one', () => {
    const { container } = renderStaff(
      <ConfirmScreen device={`<img src=x onerror=alert(1)>${'a'.repeat(300)}`} />,
    );
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByTestId('confirm-title').textContent?.length).toBeLessThan(250);
  });

  it('Scenario: Continue posts the decision and then says to go back to the app', async () => {
    renderStaff(<ConfirmScreen device="iOS · Safari" />);
    fetchMock.mockResolvedValueOnce(json(200, { status: 'confirmed' }));
    fireEvent.click(screen.getByTestId('confirm-continue'));
    expect((await screen.findByTestId('confirm-done')).textContent).toBe(
      'Go back to the Point app.',
    );
    expect(screen.getByTestId('confirm-title').textContent).toBe('Signed in');
    expect(bodyOf(0)).toStrictEqual({ decision: 'continue' });
    expect(String(posts()[0]?.[0])).toBe('/api/v1/auth/handoff/confirm');
    expect(screen.queryByTestId('confirm-continue')).toBeNull();
  });

  it('Scenario: Cancel posts the cancel decision and shows the cancelled text', async () => {
    renderStaff(<ConfirmScreen device="iOS · Safari" />);
    fetchMock.mockResolvedValueOnce(json(200, { status: 'cancelled' }));
    fireEvent.click(screen.getByTestId('confirm-cancel'));
    expect((await screen.findByTestId('confirm-cancelled')).textContent).toBe('Sign-in cancelled.');
    expect(bodyOf(0)).toStrictEqual({ decision: 'cancel' });
  });

  it('each button posts once: both are disabled while the answer is on its way', async () => {
    renderStaff(<ConfirmScreen device="iOS · Safari" />);
    let finish: (response: Response) => void = () => undefined;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
    );
    fireEvent.click(screen.getByTestId('confirm-continue'));
    await waitFor(() =>
      expect(screen.getByTestId('confirm-cancel').hasAttribute('disabled')).toBe(true),
    );
    fireEvent.click(screen.getByTestId('confirm-continue'));
    fireEvent.click(screen.getByTestId('confirm-cancel'));
    expect(posts()).toHaveLength(1);
    finish(json(200, { status: 'confirmed' }));
    await screen.findByTestId('confirm-done');
  });

  it('a 401 (no cookie, expired, already decided) shows the expired text and no buttons', async () => {
    renderStaff(<ConfirmScreen device="iOS · Safari" />);
    fetchMock.mockResolvedValueOnce(json(401, problem(401, 'handoff_invalid')));
    fireEvent.click(screen.getByTestId('confirm-continue'));
    expect((await screen.findByTestId('confirm-expired')).textContent).toBe(
      'This sign-in did not finish. Tap Continue with Google to start again.',
    );
    expect(screen.queryByTestId('confirm-cancel')).toBeNull();
  });

  it('reads and writes no cookie and no web storage', async () => {
    renderStaff(<ConfirmScreen device="iOS · Safari" />);
    fetchMock.mockResolvedValueOnce(json(200, { status: 'confirmed' }));
    fireEvent.click(screen.getByTestId('confirm-continue'));
    await screen.findByTestId('confirm-done');
    expect(document.cookie).toBe('');
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });
});
