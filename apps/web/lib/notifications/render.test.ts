import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';

import { type Locale, loadMessages } from '@point/i18n';

import { type Translator, renderNotification } from './render';

// add-notifications-inbox task 8.1 — "Notification text is rendered in the viewer's language from the key"
// (D-PLT-03 · AD-L10N-01 / 02 · AD-FMT-10 · AD-FMT-02 / 03 · design D12): the exact texts of the brief, a null
// device label, an unknown key, a Myanmar customer name, the Myanmar-time date and time parameters.
function translator(locale: Locale): Translator {
  // The root namespace of the language file, as `useTranslations()` gives it.
  return createTranslator({ locale, messages: loadMessages(locale) }) as unknown as Translator;
}
const render = (locale: Locale, template_key: string, payload: Record<string, unknown>) =>
  renderNotification({ template_key, payload }, translator(locale), { locale });

const DEVICE = { device_label: 'Windows · Chrome', at: '2026-10-04T17:30:00+06:30' };

describe('add-notifications-inbox · renderNotification', () => {
  it("Scenario: Same row, two languages — Ko Aung's 04/Oct sign-in", () => {
    expect(render('en', 'notification.login.new_device', DEVICE)).toBe(
      'New sign-in on Windows · Chrome on 04/Oct/2026 at 5:30 PM.',
    );
    expect(render('my', 'notification.login.new_device', DEVICE)).toBe(
      '04/Oct/2026 5:30 PM မှာ Windows · Chrome ကနေ အကောင့်ထဲ ဝင်ထားပါတယ်။',
    );
  });

  it('Scenario: A sign-in with no device label — "Unknown device"', () => {
    const payload = { device_label: null, at: '2026-10-05T10:20:00+06:30' };
    expect(render('en', 'notification.login.new_device', payload)).toBe(
      'New sign-in on Unknown device on 05/Oct/2026 at 10:20 AM.',
    );
    expect(render('my', 'notification.login.new_device', payload)).toBe(
      '05/Oct/2026 10:20 AM မှာ မသိသော စက် ကနေ အကောင့်ထဲ ဝင်ထားပါတယ်။',
    );
  });

  it('Scenario: An unknown template — notification.unknown, never the key', () => {
    expect(render('en', 'notification.future.type', {})).toBe('You have a new notification.');
    expect(render('my', 'notification.future.type', {})).toBe('အသိပေးချက် အသစ် ရှိပါတယ်။');
  });

  it('Scenario: A Myanmar customer name shows as stored, in both languages', () => {
    // `leave.requested` is the nearest installed template with a name parameter.
    const payload = { employee: 'မသီရိ', dates: '08/Oct/2026' };
    expect(render('en', 'notification.leave.requested', payload)).toContain('မသီရိ');
    expect(render('my', 'notification.leave.requested', payload)).toContain('မသီရိ');
  });

  it('a timestamp at +00:00 shows in Asia/Yangon (shifted by 6 h 30 min)', () => {
    expect(
      render('en', 'notification.login.new_device', {
        device_label: 'Phone',
        at: '2026-10-04T17:30:00+00:00',
      }),
    ).toBe('New sign-in on Phone on 05/Oct/2026 at 12:00 AM.');
  });

  it('`starts_at` gives {starts_at_date} and {starts_at_time}; other members pass as they are', () => {
    const t = Object.assign(
      (key: string, values?: Record<string, string | number>) => JSON.stringify([key, values]),
      { has: () => true },
    );
    const text = renderNotification(
      {
        template_key: 'notification.booking.new',
        payload: {
          customer_name: 'Ma Su',
          starts_at: '2026-10-05T14:00:00+06:30',
          quantity: 3,
          nothing: null,
          nested: { a: 1 },
        },
      },
      t,
      { locale: 'en' },
    );
    expect(JSON.parse(text)).toStrictEqual([
      'notification.booking.new',
      {
        customer_name: 'Ma Su',
        starts_at: '2026-10-05T14:00:00+06:30',
        starts_at_date: '05/Oct/2026',
        starts_at_time: '2:00 PM',
        quantity: 3,
      },
    ]);
  });

  it('a member named like a timestamp whose value is not an instant is passed as it is', () => {
    const t = Object.assign(
      (key: string, values?: Record<string, string | number>) => JSON.stringify(values),
      { has: () => true },
    );
    const text = renderNotification(
      { template_key: 'notification.x', payload: { renewed_at: 'yesterday' } },
      t,
      { locale: 'en' },
    );
    expect(JSON.parse(text)).toStrictEqual({ renewed_at: 'yesterday' });
  });

  it('digits stay 0 – 9 in Myanmar', () => {
    expect(render('my', 'notification.login.new_device', DEVICE)).toMatch(/\d{2}\/Oct\/\d{4}/);
  });
});
