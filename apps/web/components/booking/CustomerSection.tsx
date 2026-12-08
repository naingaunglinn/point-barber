'use client';

import { type E164, type Instant, formatDate } from '@point/shared';
import {
  type FieldError,
  FormField,
  PhoneInput,
  type PhoneValue,
  TextInput,
  useFormat,
} from '@point/ui';
import { useTranslations } from 'next-intl';

import type { PhoneLookup } from '../../lib/booking/queries';

// The first two sections of the booking drawer (AD-BKG-01 1 – 2 · AD-FORM-10 · AD-BKG-06 · D-CUS-03 · F-BK-19 ·
// owner #10 · add-staff-booking task 7.2): the phone — on a complete number the drawer reads the customer
// (P3.CUS.02) and says "Existing customer: <name> · last visit <date>" or "New customer", with the hint that
// the phone is fixed once saved and, from the earliest upcoming booking, the info note that never blocks Save —
// then the name for this booking, prefilled from the customer, with the hint that the record keeps its name.

export interface CustomerSectionProps {
  readonly phone: string;
  readonly onPhone: (value: PhoneValue) => void;
  /** The number is complete: typing paused on a valid one, or the field was left (PhoneInput). */
  readonly onPhoneComplete: (phone: E164) => void;
  readonly phoneError?: FieldError | undefined;
  readonly lookup: PhoneLookup;
  readonly name: string;
  readonly onName: (name: string) => void;
  readonly nameError?: FieldError | undefined;
}

export function CustomerSection({
  phone,
  onPhone,
  onPhoneComplete,
  phoneError,
  lookup,
  name,
  onName,
  nameError,
}: CustomerSectionProps) {
  const t = useTranslations('booking.drawer');
  const tWarning = useTranslations('warning');
  const format = useFormat('CustomerSection');
  const upcoming = lookup.kind === 'existing' ? lookup.customer.upcoming_bookings[0] : undefined;
  return (
    <>
      <section className="grid gap-2" data-testid="booking-section-phone">
        <FormField
          label={t('phone.label')}
          required
          helper={t('phone.fixedHint')}
          error={phoneError}
        >
          {(control) => (
            <PhoneInput
              {...control}
              value={phone}
              onChange={onPhone}
              onComplete={onPhoneComplete}
            />
          )}
        </FormField>
        {lookup.kind === 'existing' && (
          <p data-testid="booking-customer">
            {lookup.customer.last_visit_at === null
              ? t('phone.existing', { name: lookup.customer.name })
              : t('phone.lastVisit', {
                  name: lookup.customer.name,
                  date: formatDate(lookup.customer.last_visit_at as Instant, format),
                })}
          </p>
        )}
        {lookup.kind === 'new' && <p data-testid="booking-customer">{t('phone.new')}</p>}
        {upcoming !== undefined && (
          <p className="text-sm text-muted-foreground" data-testid="booking-upcoming-note">
            {tWarning('customer_has_upcoming_booking', {
              date: formatDate(upcoming.starts_at as Instant, format),
            })}
          </p>
        )}
      </section>
      <section data-testid="booking-section-name">
        <FormField label={t('name.label')} required helper={t('name.hint')} error={nameError}>
          {(control) => <TextInput {...control} value={name} onChange={onName} maxLength={255} />}
        </FormField>
      </section>
    </>
  );
}
