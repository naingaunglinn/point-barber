'use client';

import Image from 'next/image';

import { siteMediaLoader } from '../../lib/site/media';

// Every picture of the site (FE-PERF-05 · FE-PERF-06 · P8-RULE-04): `next/image` with `sizes`, the width and height
// of its box (no layout shift) and the loader that swaps the last segment of the stable media address for the
// smallest variant that is wide enough; the fallback `src` is the variant of the box's own width (not the widest of
// the `srcset`, which Next.js would pick), so a browser without `srcset` support still takes the small file. Below the fold it is lazy; the one image above the fold passes `above`,
// which preloads it and marks it high priority.
export function SiteImage({
  src,
  alt,
  width,
  height,
  sizes,
  className,
  above = false,
}: Readonly<{
  src: string;
  alt: string;
  width: number;
  height: number;
  sizes: string;
  className?: string;
  above?: boolean;
}>) {
  return (
    <Image
      loader={siteMediaLoader}
      src={src}
      alt={alt}
      width={width}
      height={height}
      sizes={sizes}
      overrideSrc={siteMediaLoader({ src, width })}
      className={className}
      preload={above}
      loading={above ? 'eager' : 'lazy'}
      fetchPriority={above ? 'high' : 'auto'}
    />
  );
}
