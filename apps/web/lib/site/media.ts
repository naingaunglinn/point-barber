import { VARIANT_WIDTHS } from '@point/shared';

// The variants of a public image (P8-RULE-04 · research E9 · add-attachments-upload design D1): the stable address
// `/api/v1/public/media/<id>/original` gives every other size by swapping the last segment. The site never asks for
// the original: it takes the smallest variant that is at least as wide as the image it draws (FE-PERF-05).

const MEDIA_PATH = /^(.*\/api\/v1\/public\/media\/[^/?#]+\/)(?:original|w\d+)$/;

/** The smallest variant that is at least `width` pixels wide (the widest for anything larger). */
export function mediaVariant(width: number): string {
  const wanted = VARIANT_WIDTHS.find((variantWidth) => variantWidth >= width);
  return `w${String(wanted ?? VARIANT_WIDTHS[VARIANT_WIDTHS.length - 1])}`;
}

/** The `loader` of `next/image` for the site: a public media address at the right variant, any other address unchanged. */
export function siteMediaLoader({ src, width }: Readonly<{ src: string; width: number }>): string {
  const match = MEDIA_PATH.exec(src);
  return match === null ? src : `${match[1] ?? ''}${mediaVariant(width)}`;
}
