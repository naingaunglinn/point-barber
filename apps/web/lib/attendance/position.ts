// The phone's position and permissions for the clock (AD-ATT-01 · CG-SEC-07 · add-attendance-clock design
// D10): the position is taken by ONE `getCurrentPosition` call at clock-in and at clock-out — never
// `watchPosition` — with the options of D10, and is handed to the request only; it is not stored in the
// browser, in a query cache or in the address.

export type PermissionKind = 'camera' | 'geolocation';
/** `unknown`: the browser cannot tell (Safari for the camera) — AC4 treats it as not granted. */
export type PermissionAnswer = 'granted' | 'denied' | 'prompt' | 'unknown';

export interface ClockPosition {
  readonly latitude: number;
  readonly longitude: number;
  readonly accuracy_meters: number;
}

/** What `getCurrentPosition` can fail with: the permission is blocked, or no usable position came. */
export class PositionError extends Error {
  constructor(readonly kind: 'denied' | 'unavailable') {
    super(kind);
    this.name = 'PositionError';
  }
}

/** `getCurrentPosition({ enableHighAccuracy: true, timeout: 15 000, maximumAge: 0 })` — design D10. */
export const POSITION_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 15_000,
  maximumAge: 0,
};

export async function permissionState(name: PermissionKind): Promise<PermissionAnswer> {
  try {
    const status = await navigator.permissions.query({ name });
    return status.state;
  } catch {
    // No Permissions API, or the browser rejects this name (Safari: camera).
    return 'unknown';
  }
}

export function currentPosition(): Promise<ClockPosition> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new PositionError('unavailable'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        resolve({
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracy_meters: coords.accuracy,
        }),
      (failure) =>
        reject(
          new PositionError(failure.code === failure.PERMISSION_DENIED ? 'denied' : 'unavailable'),
        ),
      POSITION_OPTIONS,
    );
  });
}

/** The steps of `attendance.clock.locationSteps.*` that fit the phone's browser (D11). */
export function locationStepsKey(userAgent: string): 'iphone' | 'android' {
  return /iPhone|iPad|iPod/.test(userAgent) ? 'iphone' : 'android';
}
