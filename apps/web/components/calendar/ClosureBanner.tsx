'use client';

import { LockBanner } from '@point/ui';

// The closure of the branch on the date (AD-CAL-04 · P2.SHF.01 `closures`): the banner above the grid with the
// translated title and the notice in the language of the screen (AD-L10N-03).

export function ClosureBanner({
  title,
  notice,
}: Readonly<{ title: string; notice: string | null }>) {
  return (
    <LockBanner
      message={title}
      {...(notice === null || notice === '' ? {} : { correction: { text: notice } })}
    />
  );
}
