'use client';

import type { ReactNode } from 'react';

import { Button } from '@point/ui';

// A pressed / not pressed filter chip of the stock lists (AD-LIST-01): the FilterBar's own chips only offer
// the statuses of a table, so these are the shared Button (a 44 px target — AD-A11Y-06), primary while pressed.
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
    <Button
      variant={pressed ? 'primary' : 'secondary'}
      aria-pressed={pressed}
      onClick={onPress}
      {...(testId === undefined ? {} : { 'data-testid': testId })}
    >
      {children}
    </Button>
  );
}
