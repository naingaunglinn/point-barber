'use client';

import type { ReactNode } from 'react';

// A pressed / not pressed filter chip of the stock lists (AD-LIST-01): the same look as the FilterBar's
// status chips, which only offer the statuses of a table. A 44 px target (AD-A11Y-06).
const CHIP =
  'relative inline-flex min-h-11 items-center gap-1 rounded-full border px-3 text-sm aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground';

export function ChipToggle({
  pressed,
  onPress,
  children,
  testId,
}: Readonly<{
  pressed: boolean;
  onPress: () => void;
  children: ReactNode;
  testId?: string;
}>) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onPress}
      className={CHIP}
      {...(testId === undefined ? {} : { 'data-testid': testId })}
    >
      {children}
    </button>
  );
}
