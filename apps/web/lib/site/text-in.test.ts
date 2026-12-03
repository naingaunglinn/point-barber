import { describe, expect, it } from 'vitest';

import { textIn } from './text-in';

// FE-L10N-02 · D-DB-04 — English pages show `*_en`, falling back to `*_mm`; Myanmar pages show `*_mm`.
describe('textIn', () => {
  it('English shows the English text', () =>
    expect(textIn('en', 'မြန်မာ', 'English')).toBe('English'));
  it('English falls back to Myanmar when the English is empty or null', () => {
    expect(textIn('en', 'မြန်မာ', null)).toBe('မြန်မာ');
    expect(textIn('en', 'မြန်မာ', '  ')).toBe('မြန်မာ');
  });
  it('Myanmar shows the Myanmar text and never the English', () => {
    expect(textIn('my', 'မြန်မာ', 'English')).toBe('မြန်မာ');
    expect(textIn('my', null, 'English')).toBeNull();
  });
  it('nothing in either language is null', () => expect(textIn('en', null, null)).toBeNull());
});
