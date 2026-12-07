'use client';

import { useTranslations } from 'next-intl';

import { Button } from '@point/ui';

// The busy time of an employee at another branch (AD-CAL-03 · P1.BR.01): a hatched "At {branch}" block over the
// block of the booking. It opens the booking only when `onOpen` is given — the screen gives it for a booking
// that is not redacted and that the caller may read (`canOpen`); otherwise it is plain text, not a control.

export function AwayBlock({
  branchName,
  onOpen,
}: Readonly<{ branchName: string; onOpen?: (() => void) | undefined }>) {
  const t = useTranslations('calendar');
  const label = t('block.atBranch', { branch: branchName });
  const className =
    'flex h-full w-full items-start overflow-hidden rounded-sm border border-border bg-hatch p-1 text-start text-xs font-semibold';
  if (onOpen === undefined) {
    return (
      <div data-testid="away-block" className={className}>
        <span className="rounded-sm bg-card px-1">{label}</span>
      </div>
    );
  }
  return (
    <Button
      variant="ghost"
      data-testid="away-block"
      onClick={onOpen}
      className={`${className} h-full min-h-0 justify-start font-normal hover:bg-muted`}
    >
      <span className="rounded-sm bg-card px-1">{label}</span>
    </Button>
  );
}
