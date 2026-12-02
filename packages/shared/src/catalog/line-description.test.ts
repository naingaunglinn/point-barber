import { describe, expect, it } from 'vitest';

import { lineDescription } from './line-description.js';

const hairColour = { name_mm: 'ဆံပင်ဆေးဆိုး', name_en: 'Hair colour' };
const black = { name_mm: 'အနက်', name_en: 'Black' };
const short = { name_mm: 'တို', name_en: 'Short' };

// add-option-services task 1.2 — OS-1 · F-P4-11 · D-DB-04 · design D7.
describe('lineDescription', () => {
  it('Scenario: service and two values, in both languages', () => {
    expect(lineDescription(hairColour, [black, short])).toStrictEqual({
      description_mm: 'ဆံပင်ဆေးဆိုး · အနက် · တို',
      description_en: 'Hair colour · Black · Short',
    });
  });

  it('Scenario: a part without an English name falls back to its Myanmar name', () => {
    expect(
      lineDescription(hairColour, [black, { name_mm: 'တို', name_en: null }]).description_en,
    ).toBe('Hair colour · Black · တို');
    expect(
      lineDescription({ name_mm: 'ဆံပင်ဆေးဆိုး', name_en: null }, [black]).description_en,
    ).toBe('ဆံပင်ဆေးဆိုး · Black');
  });

  it('Scenario: a service without values is its own name', () => {
    expect(lineDescription(hairColour, [])).toStrictEqual({
      description_mm: 'ဆံပင်ဆေးဆိုး',
      description_en: 'Hair colour',
    });
  });

  it('Scenario: the text is cut to 300 code points — a 200-character service and two 100-character values', () => {
    const service = { name_mm: 'က'.repeat(200), name_en: 'S'.repeat(200) };
    const values = [
      { name_mm: 'ခ'.repeat(100), name_en: 'A'.repeat(100) },
      { name_mm: 'ဂ'.repeat(100), name_en: 'B'.repeat(100) },
    ];
    const text = lineDescription(service, values);
    // 200 + 3 + 100 + 3 + 100 = 406 characters before the cut.
    expect(Array.from(text.description_mm)).toHaveLength(300);
    expect(text.description_mm).toBe(`${'က'.repeat(200)} · ${'ခ'.repeat(97)}`);
    expect(Array.from(text.description_en ?? '')).toHaveLength(300);
    expect(text.description_en).toBe(`${'S'.repeat(200)} · ${'A'.repeat(97)}`);
  });

  it('Scenario: the cut counts code points, never splitting a pair', () => {
    const service = { name_mm: '😀'.repeat(200), name_en: null };
    const text = lineDescription(service, [{ name_mm: '😀'.repeat(100), name_en: null }]);
    expect(Array.from(text.description_mm)).toHaveLength(300);
    expect(text.description_mm.endsWith('😀')).toBe(true);
  });

  it('keeps a text of exactly 300 code points whole', () => {
    const exact = lineDescription({ name_mm: 'က'.repeat(296), name_en: null }, [
      { name_mm: 'ခ', name_en: null },
    ]);
    expect(Array.from(exact.description_mm)).toHaveLength(300);
    expect(exact.description_mm).toBe(`${'က'.repeat(296)} · ခ`);
  });
});
