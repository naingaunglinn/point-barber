// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { SiteImage } from './SiteImage';

// add-public-website-pages task 8.3 · FE-PERF-05 / 06: the picture carries `sizes`, its box and the right variant.
const ORIGINAL = '/api/v1/public/media/0192f4a0-0000-7000-8000-000000000001/original';
afterEach(cleanup);

describe('SiteImage', () => {
  it('a barber photo drawn 160 px wide asks for the w400 variant, never the original', () => {
    const { container } = render(
      <SiteImage src={ORIGINAL} alt="" width={400} height={400} sizes="160px" />,
    );
    const image = container.querySelector('img');
    expect(image?.getAttribute('src')).toContain('/w400');
    expect(image?.getAttribute('srcset') ?? '').not.toContain('/original');
    expect(image?.getAttribute('sizes')).toBe('160px');
    expect(image?.getAttribute('width')).toBe('400');
    expect(image?.getAttribute('height')).toBe('400');
  });

  it('is lazy below the fold and eager with high priority above it', () => {
    const below = render(<SiteImage src={ORIGINAL} alt="" width={4} height={3} sizes="100vw" />);
    expect(below.container.querySelector('img')?.getAttribute('loading')).toBe('lazy');
    cleanup();
    const above = render(
      <SiteImage src={ORIGINAL} alt="" width={4} height={3} sizes="100vw" above />,
    );
    const image = above.container.querySelector('img');
    expect(image?.getAttribute('loading')).toBe('eager');
    expect(image?.getAttribute('fetchpriority')).toBe('high');
  });
});
