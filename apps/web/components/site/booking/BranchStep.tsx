'use client';

import { useTranslations } from 'next-intl';

import { localized } from '@point/shared';
import { Button } from '@point/ui';

import { allWindowClosed } from '../../../lib/site/booking/closures';
import { textIn } from '../../../lib/site/text-in';
import { useMmtNow } from '../../../lib/site/use-mmt-now';
import { ClosureNotice } from '../ClosureNotice';
import { OpenStatus } from '../OpenStatus';
import { useBookingFlow } from './flow-context';

// The branch step (FE-BK-02 · FE-IA-03 · D-WEB-04 · task 9.1): the public branches as cards with their name, address,
// today's status and closure notices; a branch whose closure covers the whole booking window is disabled and shows its
// notice. Skipped for a valid `branch` of the address; for an unknown code the step opens with "We couldn't find that
// branch — please choose one". Closures hold only the closed dates, never the whole branch (owner 01/Oct).
export function BranchStep() {
  const t = useTranslations('book.branch');
  const { locale, branches, selection, choose, goTo } = useBookingFlow();
  const now = useMmtNow();
  const unknown =
    selection.branch !== null && !branches.some((branch) => branch.code === selection.branch);
  return (
    <div className="flex flex-col gap-4" data-slot="branch-step">
      {unknown ? (
        <p role="alert" className="text-base font-semibold">
          {t('unknown')}
        </p>
      ) : null}
      <ul className="grid gap-3 md:grid-cols-2">
        {branches.map((branch) => {
          const name = localized(branch, 'name', locale);
          const address = textIn(locale, branch.address_mm, branch.address_en);
          const closed = now !== null && allWindowClosed(branch.closures, now);
          return (
            <li
              key={branch.code}
              data-branch={branch.code}
              className="flex flex-col gap-2 rounded-lg border border-border p-4"
            >
              <h3 className="text-lg font-bold">{name}</h3>
              {address === null ? null : (
                <p className="text-base text-muted-foreground">{address}</p>
              )}
              <OpenStatus hours={branch.hours} closures={branch.closures} />
              {branch.closures.map((closure) => (
                <ClosureNotice
                  key={`${closure.start_date}:${closure.end_date}`}
                  locale={locale}
                  branchName={name}
                  closure={closure}
                />
              ))}
              <Button
                variant="primary"
                disabled={closed}
                aria-label={t('choose', { name })}
                onClick={() => {
                  choose({ ...selection, branch: branch.code });
                  goTo('services');
                }}
              >
                {t('select')}
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
