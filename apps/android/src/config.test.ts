import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { appOriginOf, buildConfig, environmentOf } from './config.ts';

// add-android-shell task 3.1 — platform-runtime spec "The Android app shows the hosted staff app of its
// build" and "The WebView shows only its own origin and opens other links outside" (D-PLT-01 · REC-32 ·
// ADR-003 · ADR-009 · AS1 – AS3 · CG-SEC-05).
const PILOT = 'https://app.pilot.point.test';

describe('buildConfig', () => {
  it('Scenario: The pilot build opens the pilot host — server.url is APP_ORIGIN', () => {
    const config = buildConfig({ APP_ORIGIN: PILOT, ANDROID_ENV: 'pilot' });
    expect(config.server?.url).toBe(PILOT);
    expect(config.appName).toBe('Point Barbershop');
  });

  it('a build without APP_ORIGIN fails, empty or missing', () => {
    expect(() => buildConfig({})).toThrow('APP_ORIGIN is required');
    expect(() => buildConfig({ APP_ORIGIN: '' })).toThrow('APP_ORIGIN is required');
    expect(() => buildConfig({ APP_ORIGIN: '   ' })).toThrow('APP_ORIGIN is required');
  });

  it('allowNavigation is the host of APP_ORIGIN only', () => {
    expect(buildConfig({ APP_ORIGIN: PILOT }).server?.allowNavigation).toStrictEqual([
      'app.pilot.point.test',
    ]);
    expect(
      buildConfig({ APP_ORIGIN: 'https://app.point.test:8443' }).server?.allowNavigation,
    ).toStrictEqual(['app.point.test']);
  });

  it('cleartext traffic and mixed content are off, the error page is the bundled offline page', () => {
    const config = buildConfig({ APP_ORIGIN: PILOT });
    expect(config.server?.cleartext).toBe(false);
    expect(config.android?.allowMixedContent).toBe(false);
    expect(config.server?.errorPath).toBe('offline.html');
    expect(config.webDir).toBe('www');
  });

  it.each([
    ['http://app.point.test', 'https:'],
    ['file:///sdcard/', 'https:'],
    ['not an address', 'an address'],
    ['https://user:pw@app.point.test', 'credentials'],
    ['https://app.point.test/staff', 'no path'],
    ['https://app.point.test/?x=1', 'query'],
    ['https://app.point.test/#top', 'fragment'],
  ])('refuses APP_ORIGIN %s', (origin, reason) => {
    expect(() => buildConfig({ APP_ORIGIN: origin })).toThrow(reason);
  });

  it('keeps the origin of a trailing-slash address', () => {
    expect(buildConfig({ APP_ORIGIN: `${PILOT}/` }).server?.url).toBe(PILOT);
    expect(appOriginOf({ APP_ORIGIN: `${PILOT}/` }).hostname).toBe('app.pilot.point.test');
  });
});

describe('the application id per environment (AS2)', () => {
  it.each(['development', 'pilot', 'production'])('com.point.barbershop.%s', (environment) => {
    expect(buildConfig({ APP_ORIGIN: PILOT, ANDROID_ENV: environment }).appId).toBe(
      `com.point.barbershop.${environment}`,
    );
  });

  it('is development when the environment is not named, and an unknown one fails', () => {
    expect(buildConfig({ APP_ORIGIN: PILOT }).appId).toBe('com.point.barbershop.development');
    expect(environmentOf({ ANDROID_ENV: undefined })).toBe('development');
    expect(() => buildConfig({ APP_ORIGIN: PILOT, ANDROID_ENV: 'staging' })).toThrow('staging');
  });
});

describe('no updater and no store (AS3)', () => {
  it('has no plug-in configuration and the project depends on no updater', () => {
    expect(buildConfig({ APP_ORIGIN: PILOT })).not.toHaveProperty('plugins');
    const manifest: unknown = JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    );
    expect(JSON.stringify(manifest)).not.toMatch(/updater|live-update|capgo|appflow/i);
  });
});
