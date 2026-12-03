// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';

import { loadMessages } from '@point/i18n';
import { ClockProvider, FormatProvider } from '@point/ui';

import { qrOf } from '../../test/attendance-fixtures';

vi.mock('next/dynamic', async () => ({
  default: (await import('../../test/dynamic-mock')).dynamicForTests,
}));
const { AttendanceQrCard } = await import('./AttendanceQrCard');

// add-attendance-clock design D9 / D10 — the card as the poster of AD-QR-02, in both languages.
describe('add-attendance-clock · AttendanceQrCard', () => {
  it.each([
    ['en', 'STAFF ATTENDANCE — not for customers', 'Issued 01/Oct/2026 by U Kyaw Zin'],
    ['my', 'STAFF ATTENDANCE — ဧည့်သည်အတွက် မဟုတ်ပါ', '01/Oct/2026 မှာ U Kyaw Zin ထုတ်ခဲ့'],
  ] as const)('Scenario: the card in %s', async (locale, header, issued) => {
    const { active } = qrOf();
    if (active === null) throw new Error('fixture has an active code');
    render(
      <NextIntlClientProvider
        locale={locale}
        messages={loadMessages(locale)}
        timeZone="Asia/Yangon"
      >
        <FormatProvider locale={locale} profile="app">
          <ClockProvider now={'2026-10-05T10:42:00+06:30' as never}>
            <AttendanceQrCard active={active} branchName="Point 3.0" />
          </ClockProvider>
        </FormatProvider>
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole('heading').textContent).toBe(header);
    expect(await screen.findByTestId('qr-code')).toBeTruthy();
    expect(screen.getByTestId('qr-card-issued').textContent).toBe(issued);
    expect(screen.getByTestId('qr-code').getAttribute('aria-label')).toBe(`${header} · Point 3.0`);
  });
});
