'use client';

import { encode } from 'uqr';

// The branch code drawn in the browser (AD-QR-02 v1.13 · owner AC-S3 = A · add-attendance-clock design D9):
// the text is encoded by `uqr` (MIT, no dependencies, browser only) into one `<svg>` path — no server image,
// nothing stored. Dark modules on the page's light ground (the staff theme has no dark mode) with the 4-module
// quiet zone the standard asks for, so a phone camera reads it from a screen (error correction M, 15 %).

/** The quiet zone around the code, in modules (ISO/IEC 18004). */
const QUIET_ZONE = 4;

export function QrCodeSvg({ text, label }: Readonly<{ text: string; label: string }>) {
  const { data, size } = encode(text, { ecc: 'M', border: 0 });
  const side = size + QUIET_ZONE * 2;
  const path = data
    .flatMap((row, y) =>
      row.flatMap((dark, x) => (dark ? [`M${x + QUIET_ZONE} ${y + QUIET_ZONE}h1v1h-1z`] : [])),
    )
    .join('');
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${side} ${side}`}
      shapeRendering="crispEdges"
      className="aspect-square w-full max-w-72 bg-background"
      data-testid="qr-code"
    >
      <path d={path} className="fill-foreground" />
    </svg>
  );
}
