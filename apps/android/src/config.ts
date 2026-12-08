import type { CapacitorConfig } from '@capacitor/cli';

// The Capacitor configuration of one build (add-android-shell design D1 · D2 · D3 · ADR-003 · AS1 – AS3):
// the WebView loads the staff app of the build's `APP_ORIGIN` and nothing of the staff app is bundled, so a
// web release reaches the phone on its next page load. Only that host may be navigated to, traffic is
// HTTPS only, the one bundled page is the offline page, and there is no updater (AS3). One APK per
// environment: the application id carries the environment (AS2).

export const ENVIRONMENTS = ['development', 'pilot', 'production'] as const;
export type AndroidEnvironment = (typeof ENVIRONMENTS)[number];

export interface BuildEnv {
  /** The staff app the APK shows, e.g. `https://app.pilot.example.com` (the release job reads it from `ANDROID_APP_ORIGIN_<ENV>`). */
  readonly APP_ORIGIN?: string | undefined;
  /** Which environment the APK is built for; `development` when absent. */
  readonly ANDROID_ENV?: string | undefined;
}

export const APP_NAME = 'Point Barbershop';
export const APP_ID_PREFIX = 'com.point.barbershop';
export const OFFLINE_PAGE = 'offline.html';

const isEnvironment = (value: string): value is AndroidEnvironment =>
  ENVIRONMENTS.some((known) => known === value);

/** The environment of a build; an unknown name fails the build. */
export function environmentOf(env: BuildEnv): AndroidEnvironment {
  const name = env.ANDROID_ENV ?? 'development';
  if (!isEnvironment(name)) {
    throw new Error(`ANDROID_ENV "${name}" is not one of ${ENVIRONMENTS.join(', ')}`);
  }
  return name;
}

/** The origin of `APP_ORIGIN`: required, `https:` only, no path, query or credentials. */
export function appOriginOf(env: BuildEnv): URL {
  const raw = env.APP_ORIGIN?.trim() ?? '';
  if (raw === '') throw new Error('APP_ORIGIN is required: the build has no staff app to show');
  if (!URL.canParse(raw)) throw new Error('APP_ORIGIN is not an address');
  const url = new URL(raw);
  if (url.protocol !== 'https:') throw new Error('APP_ORIGIN must be an https: address');
  if (url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') {
    throw new Error('APP_ORIGIN must be an origin: no credentials, query or fragment');
  }
  if (url.pathname !== '/') throw new Error('APP_ORIGIN must be an origin: no path');
  return url;
}

export function buildConfig(env: BuildEnv): CapacitorConfig {
  const origin = appOriginOf(env);
  return {
    appId: `${APP_ID_PREFIX}.${environmentOf(env)}`,
    appName: APP_NAME,
    webDir: 'www',
    server: {
      url: origin.origin,
      allowNavigation: [origin.hostname],
      cleartext: false,
      errorPath: OFFLINE_PAGE,
    },
    android: { allowMixedContent: false },
  };
}
