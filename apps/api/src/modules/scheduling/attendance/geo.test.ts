import { describe, expect, it } from 'vitest';

import { EARTH_RADIUS_METERS, distanceMeters } from './geo.js';

// add-attendance-clock task 3.1 — Geo.distanceMeters (P5-RULE-13 · owner AC-S2 = A): haversine, R = 6,371,000 m,
// rounded half up. Branch 3.0 sits at 16.8000000, 96.1500000 (fixture 320).
const B3 = { latitude: 16.8, longitude: 96.15 };
const METERS_PER_DEGREE = (EARTH_RADIUS_METERS * Math.PI) / 180;
/** The point `meters` north of B3 (one meridian degree = R·π/180 metres). */
const north = (meters: number) => ({
  latitude: B3.latitude + meters / METERS_PER_DEGREE,
  longitude: B3.longitude,
});

describe('add-attendance-clock · attendance · Geo.distanceMeters', () => {
  it.each([
    [44.48, 44],
    [240.18, 240],
    [99.998, 100],
    [100.998, 101],
    [100.4, 100],
    [100.5, 101],
    [0, 0],
  ])('%s m is stored as %s m', (meters, expected) => {
    expect(distanceMeters(B3, north(meters))).toBe(expected);
  });

  it("Ko Aung's door reading 16.8004000 is 44 m from B3 and 16.8021600 is 240 m", () => {
    expect(distanceMeters(B3, { latitude: 16.8004, longitude: 96.15 })).toBe(44);
    expect(distanceMeters(B3, { latitude: 16.80216, longitude: 96.15 })).toBe(240);
  });

  it('is symmetric and handles the longitude and the date line', () => {
    const east = { latitude: 0, longitude: 1 };
    expect(distanceMeters({ latitude: 0, longitude: 0 }, east)).toBe(111_195);
    expect(distanceMeters(east, { latitude: 0, longitude: 0 })).toBe(111_195);
    expect(
      distanceMeters({ latitude: 0, longitude: 179.5 }, { latitude: 0, longitude: -179.5 }),
    ).toBe(111_195);
  });
});
