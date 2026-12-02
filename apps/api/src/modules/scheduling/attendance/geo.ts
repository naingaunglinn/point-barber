// The distance of a clock-in or clock-out to its branch (P5-RULE-13 · add-attendance-clock design D1 /
// D3 step 7 · owner AC-S2 = A): the haversine formula on a sphere of radius 6,371,000 m, rounded half up
// to whole metres. Pure — no clock, no database.

/** The mean Earth radius in metres the distance is computed with (AC-S2). */
export const EARTH_RADIUS_METERS = 6_371_000;

export interface GeoPoint {
  readonly latitude: number;
  readonly longitude: number;
}

const radians = (degrees: number): number => (degrees * Math.PI) / 180;

/** Whole metres between two points, rounded half up (99.998 → 100, 100.998 → 101). */
export function distanceMeters(a: GeoPoint, b: GeoPoint): number {
  const dLatitude = radians(b.latitude - a.latitude);
  const dLongitude = radians(b.longitude - a.longitude);
  const h =
    Math.sin(dLatitude / 2) ** 2 +
    Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(dLongitude / 2) ** 2;
  const meters = 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
  return Math.floor(meters + 0.5);
}
