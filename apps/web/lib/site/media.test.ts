import { describe, expect, it } from 'vitest';

import { mediaVariant, siteMediaLoader } from './media';

// add-public-website-pages task 8.3 · FE-PERF-05 · P8-RULE-04: a public image is taken at the smallest sufficient
// variant by swapping the last segment of its stable address (`original` → `w400` / `w800` / `w1600`).
const ORIGINAL = '/api/v1/public/media/0192f4a0-0000-7000-8000-000000000001/original';
const at = (variant: string) => ORIGINAL.replace('original', variant);

describe('mediaVariant', () => {
  it('picks the smallest variant that is wide enough', () => {
    expect(mediaVariant(1)).toBe('w400');
    expect(mediaVariant(160)).toBe('w400');
    expect(mediaVariant(400)).toBe('w400');
    expect(mediaVariant(401)).toBe('w800');
    expect(mediaVariant(800)).toBe('w800');
    expect(mediaVariant(801)).toBe('w1600');
    expect(mediaVariant(3840)).toBe('w1600');
  });
});

describe('siteMediaLoader', () => {
  it('a 160 px barber photo requests the w400 variant', () => {
    expect(siteMediaLoader({ src: ORIGINAL, width: 160 })).toBe(at('w400'));
  });
  it('a full-width phone image at 2x requests w800, a wide cover w1600', () => {
    expect(siteMediaLoader({ src: ORIGINAL, width: 720 })).toBe(at('w800'));
    expect(siteMediaLoader({ src: ORIGINAL, width: 1920 })).toBe(at('w1600'));
  });
  it('takes an address that already names a variant to the wanted one', () => {
    expect(siteMediaLoader({ src: at('w1600'), width: 160 })).toBe(at('w400'));
  });
  it('leaves any other address as it is', () => {
    expect(siteMediaLoader({ src: '/media/cover-a.jpg', width: 800 })).toBe('/media/cover-a.jpg');
    expect(siteMediaLoader({ src: 'https://cdn.example/a/original', width: 800 })).toBe(
      'https://cdn.example/a/original',
    );
  });
  it('keeps a site origin in front of the media path', () => {
    expect(siteMediaLoader({ src: `https://point.test${ORIGINAL}`, width: 300 })).toBe(
      `https://point.test${at('w400')}`,
    );
  });
});
