import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { LOCALES } from './config';

// Keep sorted; new entries go in their sorted place.
// `error.json` is sorted by key in both languages so two changes that each add a message do not
// collide at the end of the file (a merge-conflict hotspot, 30/Nov/2026). A JSON file cannot hold a
// comment, so the rule is written here.
describe('error.json', () => {
  it.each(LOCALES)('has its keys in sorted order in %s', (locale) => {
    const file = new URL(`../messages/${locale}/error.json`, import.meta.url);
    const keys = Object.keys(JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>);
    expect(keys).toEqual([...keys].sort());
  });
});
