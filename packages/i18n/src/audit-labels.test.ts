import { describe, expect, it } from 'vitest';

import { LOCALES } from './config';
import { loadMessages } from './messages';

// add-audit-log-screen task 4.1 — the `audit` and `field` namespaces (design D6 · R4): every key exists in
// both languages with a text, so the detail drawer never falls back to a column name in one language only
// for a table the project has labelled, and the entity filter names every table it offers.

function leaves(
  tree: unknown,
  path: readonly string[] = [],
): readonly (readonly [string, unknown])[] {
  if (typeof tree !== 'object' || tree === null) return [[path.join('.'), tree]];
  return Object.entries(tree).flatMap(([key, value]) => leaves(value, [...path, key]));
}

describe.each(['audit', 'field'] as const)('namespace %s', (namespace) => {
  const [my, en] = [leaves(loadMessages('my')[namespace]), leaves(loadMessages('en')[namespace])];

  it('has the same keys in my and en', () => {
    expect(my.map(([key]) => key)).toEqual(en.map(([key]) => key));
  });

  it.each(LOCALES)('has a text for every key in %s', (locale) => {
    const entries = leaves(loadMessages(locale)[namespace]);
    expect(entries.length).toBeGreaterThan(0);
    for (const [key, value] of entries) {
      expect(typeof value, `${namespace}.${key} (${locale})`).toBe('string');
      expect((value as string).trim(), `${namespace}.${key} (${locale})`).not.toBe('');
    }
  });
});

describe('the entity filter', () => {
  it.each(LOCALES)('names every table that has field labels, in %s', (locale) => {
    const messages = loadMessages(locale);
    for (const table of Object.keys(messages.field)) {
      expect(Object.keys(messages.audit.entity), `audit.entity.${table}`).toContain(table);
    }
  });

  it('labels the three sources of audit_events', () => {
    expect(Object.keys(loadMessages('en').audit.source)).toEqual(['1', '2', '3']);
  });
});
