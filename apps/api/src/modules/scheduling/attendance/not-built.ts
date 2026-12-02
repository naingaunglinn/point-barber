import { NotImplementedException } from '@nestjs/common';

// add-attendance-records task 2.1 — the eleven routes of P5.ATR.01 – 09 and P5.EXC.01 – 02 are declared first, with
// the access decorators of design D1, so their permission rules are reviewed once and pinned by the access tests.
// The reads of part A2 are built; the writes (A3), the summary and the "who is in" read (A5) and the resolution (A5)
// answer 501 until their part lands (the pattern of add-website-management's `not-built.ts`).

/** The body of a declared route whose part has not landed. */
export function notBuilt(route: string): never {
  throw new NotImplementedException(`${route} is built by a later part of add-attendance-records`);
}
