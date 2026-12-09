import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { renderOfflinePage, tokenValue } from './offline-page.ts';

// add-android-shell task 3.4 — platform-runtime spec "An unreachable server shows the bundled error page
// with Retry" (ADR-003 · D-VIS-13 · AD-STATE-05 · AS9 — design D9).
const template = readFileSync(new URL('../offline/offline.html', import.meta.url), 'utf8');
const values = {
  origin: 'https://app.pilot.point.test',
  background: 'oklch(1 0 0)',
  foreground: 'oklch(0.145 0 0)',
};

describe('the offline page', () => {
  it('has Retry load APP_ORIGIN again, and the tokens of the staff app', () => {
    const page = renderOfflinePage(template, values);
    expect(page).toContain("location.replace('https://app.pilot.point.test')");
    expect(page).toContain('--background: oklch(1 0 0);');
    expect(page).toContain('--foreground: oklch(0.145 0 0);');
    expect(page).not.toContain('{{');
  });

  it('says it in both languages on one page, with one Retry button', () => {
    const page = renderOfflinePage(template, values);
    expect(page).toContain('<section lang="my">');
    expect(page).toContain('<section lang="en">');
    expect(page).toContain("Can't reach Point");
    expect(page).toContain('Check your internet connection and try again.');
    expect(page.match(/<button/g)).toHaveLength(1);
    expect(page).toContain('Retry');
  });

  it('writes no remote address and loads nothing from the network', () => {
    const page = renderOfflinePage(template, values);
    expect(page.match(/https?:\/\//g)).toStrictEqual(['https://']);
    expect(page).not.toMatch(/<(?:link|img|iframe)\b|src=|@import/);
  });

  it.each(["x'); alert(1); ('", 'a"b', '<script>', 'a}b', 'a\\b'])(
    'refuses a value that could break out of its place: %s',
    (bad) => {
      expect(() => renderOfflinePage(template, { ...values, origin: bad })).toThrow('not safe');
      expect(() => renderOfflinePage(template, { ...values, background: bad })).toThrow('not safe');
    },
  );
});

describe('tokenValue', () => {
  it('reads the first declaration of a token, as the staff app’s :root does', () => {
    const tokens =
      ':root{ --background: oklch(1 0 0); } :root[data-tree="site"] { --background: red; }';
    expect(tokenValue(tokens, 'background')).toBe('oklch(1 0 0)');
  });

  it('reads the real token file', () => {
    const tokens = readFileSync(
      new URL('../../../packages/ui/tokens.css', import.meta.url),
      'utf8',
    );
    expect(tokenValue(tokens, 'background')).toMatch(/^oklch\(/);
    expect(tokenValue(tokens, 'foreground')).toMatch(/^oklch\(/);
  });

  it('fails when a token is missing', () => {
    expect(() => tokenValue(':root{}', 'background')).toThrow('--background');
  });
});
