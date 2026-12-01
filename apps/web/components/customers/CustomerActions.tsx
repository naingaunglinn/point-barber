'use client';

import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';

import {
  type ActiveBookingsContext,
  type CustomerDto,
  CustomerLimits,
  CustomerStatus,
  ErrorCode,
  type Problem,
  activeBookingsContextSchema,
} from '@point/shared';
import { type Action, FormAlert, ReasonDialog, toast } from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { useCustomerAccess } from '../../lib/customers/access';
import {
  useArchiveCustomer,
  useRestoreCustomer,
  useSetCustomerStatus,
} from '../../lib/customers/queries';

// The actions of a customer's page header (add-customer-management spec "The customer page edits,
// deactivates, archives and restores for the right holders" · AD-CUS-02 · AD-RSN-01 · AD-CONF-01 /
// 02 · AD-PERM-02 · owner CM5 · design D11 · task 4.9): *Edit* for `customer.update`; for
// `customer.delete` *Deactivate* / *Re-activate* at once (reversible — no confirm) and *Archive* through
// the reason dialog, which shows the consequence and an optional note of at most 500 characters; a 409
// `customer_has_active_bookings` stays inside the dialog with the count and the customer stays as it was.
// An archived customer offers *Restore* only (CM5) — and no *Edit*. Every success shows its toast; the page
// then shows the customer the API answered.

export interface CustomerActions {
  /** The header's secondary actions; a destructive one goes behind the header's ⋮ menu. */
  readonly actions: readonly Action[];
  /** The archive dialog. */
  readonly dialog: ReactNode;
  /** A refused deactivate, re-activate or restore, for the top of the page. */
  readonly alert: ReactNode;
}

/** A refusal; a request that got no answer is `unknown`. */
type Refusal = Pick<Problem, 'code' | 'request_id'> & { readonly context?: unknown };

function refusalOf(error: unknown): Refusal {
  return error instanceof ApiProblem ? error.problem : { code: 'unknown', request_id: '' };
}

/** The count of a 409 `customer_has_active_bookings`, or null for another refusal. */
function activeBookingsOf(refusal: Refusal): ActiveBookingsContext | null {
  if (refusal.code !== ErrorCode.CUSTOMER_HAS_ACTIVE_BOOKINGS) return null;
  const parsed = activeBookingsContextSchema.safeParse(refusal.context);
  return parsed.success ? parsed.data : null;
}

export function useCustomerActions(
  customer: CustomerDto,
  onEdit: () => void,
): CustomerActions {
  const t = useTranslations('customer');
  const access = useCustomerAccess();
  const setStatus = useSetCustomerStatus(customer.id);
  const archive = useArchiveCustomer(customer.id);
  const restore = useRestoreCustomer();
  const [asking, setAsking] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [pageRefusal, setPageRefusal] = useState<Refusal | null>(null);

  const archived = customer.archived_at !== null;
  const active = customer.status === CustomerStatus.ACTIVE;
  const close = () => {
    setAsking(false);
    setRefusal(null);
  };

  /** Runs one write of the header; a refusal is the alert at the top of the page. */
  const run = async (write: () => Promise<unknown>, done: string) => {
    setPageRefusal(null);
    try {
      await write();
      toast.success(done);
    } catch (error) {
      setPageRefusal(refusalOf(error));
    }
  };

  const actions: readonly Action[] = [
    {
      label: t('action.edit'),
      allowed: access.update && !archived,
      testId: 'customer-edit',
      onPress: onEdit,
    },
    {
      label: t('action.deactivate'),
      allowed: access.remove && !archived && active,
      testId: 'customer-deactivate',
      onPress: () =>
        run(
          () => setStatus.mutateAsync({ status: CustomerStatus.INACTIVE }),
          t('toast.deactivated'),
        ),
    },
    {
      label: t('action.reactivate'),
      allowed: access.remove && !archived && !active,
      testId: 'customer-reactivate',
      onPress: () =>
        run(() => setStatus.mutateAsync({ status: CustomerStatus.ACTIVE }), t('toast.reactivated')),
    },
    {
      label: t('action.restore'),
      allowed: access.remove && archived,
      testId: 'customer-restore',
      onPress: () => run(() => restore.mutateAsync(customer.id), t('toast.restored')),
    },
    {
      label: t('action.archive'),
      allowed: access.remove && !archived,
      destructive: true,
      testId: 'customer-archive',
      onPress: () => {
        setRefusal(null);
        setAsking(true);
      },
    },
  ];

  const activeBookings = refusal === null ? null : activeBookingsOf(refusal);
  const dialog = (
    <ReasonDialog
      open={asking}
      title={t('archive.title')}
      consequence={t('archive.consequence', { name: customer.name })}
      source={{ type: 'free' }}
      note="optional"
      noteLabel={t('archive.note')}
      noteMaxLength={CustomerLimits.ARCHIVE_NOTE_MAX}
      keepLabel={t('archive.keep')}
      confirmLabel={t('archive.confirm')}
      destructive
      alert={
        refusal === null ? null : activeBookings === null ? (
          <FormAlert problem={refusal} />
        ) : (
          <FormAlert
            problem={refusal}
            params={activeBookings}
            data-testid="customer-has-active-bookings"
          />
        )
      }
      onCancel={close}
      onConfirm={async (result) => {
        setRefusal(null);
        try {
          await archive.mutateAsync({
            ...(result.note === null || result.note === undefined ? {} : { note: result.note }),
          });
          toast.success(t('toast.archived'));
          close();
        } catch (error) {
          setRefusal(refusalOf(error));
        }
      }}
    />
  );

  return {
    actions,
    dialog,
    alert: pageRefusal === null ? null : <FormAlert problem={pageRefusal} />,
  };
}
