// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadMessages } from '@point/i18n';

import { installBrowser, promptEvent } from '../../../../test/install-browser';
import { renderStaff } from '../../../../test/render';
import { InstallScreen } from './install-screen';

// add-pwa-install tasks 4.2 – 4.4 — spec "The guide shows the Android and the iPhone steps, the device's own
// first", "Android installs with the browser's own prompt when it is offered", "The iPhone steps end with
// signing in inside the installed app" and "The installed app says it is installed" (PW8 · PW9 · AD-PWA-02).
const EN = loadMessages('en').install;
const MY = loadMessages('my').install;

let stop: () => void;
beforeEach(() => {
  stop = installBrowser();
});
afterEach(() => stop());

/** Another browser than the default phone: tears the first down and sets the new one up. */
function browser(options: Parameters<typeof installBrowser>[0]): void {
  stop();
  stop = installBrowser(options);
}

/** The headings of the sections in page order. */
const sections = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);

describe('the install guide — the two sections', () => {
  it('shows the title and both sections, Android first on a browser with neither signal', () => {
    renderStaff(<InstallScreen />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(EN.title);
    expect(sections()).toEqual([EN.android.title, EN.ios.title]);
  });

  it('Scenario: An iPhone sees its own steps first — navigator.standalone is defined', async () => {
    browser({ navigatorStandalone: false });
    renderStaff(<InstallScreen />);
    await waitFor(() => expect(sections()).toEqual([EN.ios.title, EN.android.title]));
  });

  it('a kept install prompt puts Android first even when navigator.standalone exists', async () => {
    browser({ navigatorStandalone: false });
    renderStaff(<InstallScreen />);
    act(() => void window.dispatchEvent(promptEvent().event));
    await waitFor(() => expect(sections()).toEqual([EN.android.title, EN.ios.title]));
  });

  it('is in Myanmar when the page is', () => {
    renderStaff(<InstallScreen />, { locale: 'my' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(MY.title);
  });
});

describe('the Android section (PW9)', () => {
  it('Scenario: Without the event, the menu steps — no Install button', () => {
    renderStaff(<InstallScreen />);
    expect(screen.queryByTestId('install-button')).toBeNull();
    const steps = within(screen.getByTestId('install-android-steps')).getAllByRole('listitem');
    expect(steps.map((li) => li.textContent)).toEqual([
      EN.android.step1,
      EN.android.step2,
      EN.android.step3,
      EN.android.apk,
    ]);
  });

  it('Scenario: Chrome offers the install — Install opens the prompt, then the button is gone', async () => {
    const { event, prompt } = promptEvent();
    renderStaff(<InstallScreen />);
    act(() => void window.dispatchEvent(event));
    const button = await screen.findByTestId('install-button');
    expect(button.textContent).toBe(EN.android.button);
    expect(screen.queryByTestId('install-android-steps')).toBeNull();
    fireEvent.click(button);
    expect(prompt).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByTestId('install-button')).toBeNull());
    expect(screen.getByTestId('install-android-steps')).toBeTruthy();
  });
});

describe('the Android app step (add-android-shell task 2.5 · AS4)', () => {
  it.each([
    ['en', EN],
    ['my', MY],
  ] as const)(
    'Scenario: The APK step — last in the menu steps, %s, with no link',
    (locale, text) => {
      renderStaff(<InstallScreen />, { locale });
      const section = screen.getByTestId('install-android');
      const steps = within(section).getAllByRole('listitem');
      expect(steps.at(-1)?.textContent).toBe(text.android.apk);
      expect(steps.at(-1)?.getAttribute('data-testid')).toBe('install-android-apk');
      expect(within(section).queryAllByRole('link')).toHaveLength(0);
    },
  );

  it('is the last thing of the section while the Install button is offered, with no link', async () => {
    renderStaff(<InstallScreen />);
    act(() => void window.dispatchEvent(promptEvent().event));
    const button = await screen.findByTestId('install-button');
    const section = screen.getByTestId('install-android');
    const apk = within(section).getByTestId('install-android-apk');
    expect(apk.textContent).toBe(EN.android.apk);
    expect(button.compareDocumentPosition(apk) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(section.lastElementChild).toBe(apk);
    expect(within(section).queryAllByRole('link')).toHaveLength(0);
  });
});

describe('the iPhone section (D-PLT-10 · D-PAY-07 · D-NTF-01)', () => {
  it.each([
    ['en', EN],
    ['my', MY],
  ] as const)(
    'Scenario: The iPhone section in %s — five steps in order, then the two notes',
    (locale, text) => {
      renderStaff(<InstallScreen />, { locale });
      const steps = within(screen.getByTestId('install-ios-steps')).getAllByRole('listitem');
      expect(steps.map((li) => li.textContent)).toEqual([
        text.ios.step1,
        text.ios.step2,
        text.ios.step3,
        text.ios.step4,
        text.ios.step5,
      ]);
      const section = screen.getByTestId('install-ios');
      expect(within(section).getByText(text.ios.notePrint)).toBeTruthy();
      expect(within(section).getByText(text.ios.noteBell)).toBeTruthy();
    },
  );
});

describe('the installed app', () => {
  it('Scenario: Opening the guide inside the installed app — the text, no steps, no button', () => {
    browser({ standalone: true });
    renderStaff(<InstallScreen />);
    expect(screen.getByTestId('install-installed').textContent).toBe(EN.installed);
    expect(screen.queryByTestId('install-android')).toBeNull();
    expect(screen.queryByTestId('install-ios')).toBeNull();
    expect(screen.queryByTestId('install-button')).toBeNull();
  });

  it('an iPhone Home Screen app (navigator.standalone is true) says it is installed', () => {
    browser({ navigatorStandalone: true });
    renderStaff(<InstallScreen />);
    expect(screen.getByTestId('install-installed')).toBeTruthy();
  });
});
