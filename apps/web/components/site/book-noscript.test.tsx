import { NextIntlClientProvider } from 'next-intl';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { loadMessages } from '@point/i18n';

import { branch } from '../../test/site-fixtures';
import { BookNoscript } from './BookNoscript';

// add-public-website-pages task 6.5 — spec "Without JavaScript": the markup a browser without scripts receives. React
// does not render `<noscript>` children on the client, so the test reads the server markup.
const markup = (locale: 'en' | 'my') =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={loadMessages(locale)}>
      <BookNoscript locale={locale} branches={[branch('B1'), branch('B2'), branch('B3')]} />
    </NextIntlClientProvider>,
  );

describe('BookNoscript', () => {
  it('Scenario: Without JavaScript — the FE-BK-16 message and the phone numbers of B1, B2 and B3', () => {
    const html = markup('en');
    expect(html.startsWith('<noscript>')).toBe(true);
    expect(html).toContain('Online booking is temporarily unavailable. Please call the branch.');
    for (const phone of ['09 7700 0001', '09 7700 0002', '09 7700 0003']) {
      expect(html).toContain(phone);
    }
    expect(html.match(/href="tel:\+9597700000\d"/g)).toHaveLength(3);
  });

  it('the Myanmar message', () => {
    expect(markup('my')).toContain(
      'အွန်လိုင်း ချိန်းဆိုမှု ယာယီ မရနိုင်ပါ။ ဆိုင်ခွဲကို ဖုန်းခေါ်ပေးပါ။',
    );
  });
});
