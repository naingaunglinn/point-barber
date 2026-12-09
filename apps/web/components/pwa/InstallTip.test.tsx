// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadMessages } from '@point/i18n';

import { installBrowser, promptEvent } from '../../test/install-browser';
import { renderStaff } from '../../test/render';
import { INSTALL_TIP_KEY, InstallTip } from './InstallTip';

// add-pwa-install task 5.1 — spec "The first-login tip is offered once per device" (AD-LOGIN-05 · AD-LAY-03 ·
// PW10): shown only below 768 px, outside the installed app, with a kept install prompt and no flag in the
// device's storage; the flag is written when it is first shown; Not now hides it; Show me how opens the guide;
// a storage that throws counts as "not shown" and breaks nothing.
const TIP = loadMessages('en').install.tip;

let stop: () => void;
beforeEach(() => {
  window.localStorage.clear();
  stop = installBrowser();
});
afterEach(() => {
  stop();
  vi.restoreAllMocks();
});

/** Another browser than the default phone: tears the first down and sets the new one up. */
function browser(options: Parameters<typeof installBrowser>[0]): void {
  stop();
  stop = installBrowser(options);
}

const offer = () => act(() => void window.dispatchEvent(promptEvent().event));

describe('InstallTip', () => {
  it("Scenario: Ko Aung's first sign-in on his phone — the card with Show me how and Not now", async () => {
    renderStaff(<InstallTip />);
    expect(screen.queryByTestId('install-tip')).toBeNull();
    offer();
    expect((await screen.findByTestId('install-tip')).textContent).toContain(TIP.title);
    expect(screen.getByTestId('install-tip-show').textContent).toBe(TIP.show);
    expect(screen.getByTestId('install-tip-dismiss').textContent).toBe(TIP.dismiss);
  });

  it('writes the flag when it is first shown, so leaving the page counts as offered once', async () => {
    renderStaff(<InstallTip />);
    offer();
    await screen.findByTestId('install-tip');
    expect(window.localStorage.getItem(INSTALL_TIP_KEY)).not.toBeNull();
  });

  it('Scenario: Not now hides it for good — a second sign-in on the same phone shows nothing', async () => {
    renderStaff(<InstallTip />);
    offer();
    fireEvent.click(await screen.findByTestId('install-tip-dismiss'));
    expect(screen.queryByTestId('install-tip')).toBeNull();
    // The next sign-in is a new page: the browser fires the event again, the flag of the device is still there.
    browser({});
    renderStaff(<InstallTip />);
    offer();
    await act(async () => {});
    expect(screen.queryByTestId('install-tip')).toBeNull();
  });

  it('Scenario: Show me how — opens the guide', async () => {
    renderStaff(<InstallTip />);
    offer();
    expect((await screen.findByTestId('install-tip-show')).getAttribute('href')).toBe('/install');
  });

  it('Scenario: No tip on a laptop — from 768 px', async () => {
    browser({ width: 1280 });
    renderStaff(<InstallTip />);
    offer();
    await waitFor(() => expect(window.localStorage.getItem(INSTALL_TIP_KEY)).toBeNull());
    expect(screen.queryByTestId('install-tip')).toBeNull();
  });

  it('Scenario: No tip on an iPhone — it never fires beforeinstallprompt', () => {
    browser({ navigatorStandalone: false });
    renderStaff(<InstallTip />);
    expect(screen.queryByTestId('install-tip')).toBeNull();
    expect(window.localStorage.getItem(INSTALL_TIP_KEY)).toBeNull();
  });

  it('no tip inside the installed app', () => {
    browser({ standalone: true });
    renderStaff(<InstallTip />);
    offer();
    expect(screen.queryByTestId('install-tip')).toBeNull();
  });

  it('no tip when this device has shown it before', async () => {
    window.localStorage.setItem(INSTALL_TIP_KEY, '1');
    renderStaff(<InstallTip />);
    offer();
    await act(async () => {});
    expect(screen.queryByTestId('install-tip')).toBeNull();
  });

  it('a storage that throws counts as not shown, and the page still renders', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    renderStaff(<InstallTip />);
    offer();
    expect(await screen.findByTestId('install-tip')).toBeTruthy();
  });
});
