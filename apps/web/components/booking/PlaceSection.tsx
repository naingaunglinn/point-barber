'use client';

import { type Mmk, formatMoney } from '@point/shared';
import { ChoiceGroup, DataText, type FieldError, FormField, TextInput, useFormat } from '@point/ui';
import { useTranslations } from 'next-intl';

import { PLACE, type Place } from '../../lib/booking/form-values';

// The branch and the Shop / Home control (AD-BKG-01 3 · D-BKG-22 · D-SVC-06 · owner SB3 · add-staff-booking
// task 7.3): the branch is the page's context, shown as a chip; Home asks for the address (required, ≤ 1,000
// characters after trimming) and a note (optional) and shows the transport fee the quote gives.

const ADDRESS_MAX = 1_000;

export interface PlaceSectionProps {
  readonly branchName: string;
  readonly place: Place;
  readonly onPlace: (place: Place) => void;
  readonly address: string;
  readonly onAddress: (text: string) => void;
  readonly addressError?: FieldError | undefined;
  readonly note: string;
  readonly onNote: (text: string) => void;
  readonly noteError?: FieldError | undefined;
  /** The transport fee of the quote; null while there is none (no service chosen yet). */
  readonly transportFee: Mmk | null;
}

export function PlaceSection({
  branchName,
  place,
  onPlace,
  address,
  onAddress,
  addressError,
  note,
  onNote,
  noteError,
  transportFee,
}: PlaceSectionProps) {
  const t = useTranslations('booking.drawer');
  const format = useFormat('PlaceSection');
  return (
    <section className="grid gap-3" data-testid="booking-section-place">
      <p>
        <span className="text-sm text-muted-foreground">{t('place.branch')} </span>
        <span className="font-semibold" data-testid="booking-branch">
          <DataText>{branchName}</DataText>
        </span>
      </p>
      <ChoiceGroup
        aria-label={t('place.label')}
        options={[
          { value: PLACE.SHOP, label: t('place.shop'), testId: 'booking-place-shop' },
          { value: PLACE.HOME, label: t('place.home'), testId: 'booking-place-home' },
        ]}
        value={place}
        onChange={onPlace}
      />
      {place === PLACE.HOME && (
        <>
          <FormField label={t('place.address')} required error={addressError}>
            {(control) => (
              <TextInput
                {...control}
                multiline
                maxLength={ADDRESS_MAX}
                value={address}
                onChange={onAddress}
              />
            )}
          </FormField>
          <FormField label={t('place.note')} error={noteError}>
            {(control) => (
              <TextInput
                {...control}
                multiline
                maxLength={ADDRESS_MAX}
                value={note}
                onChange={onNote}
              />
            )}
          </FormField>
          {transportFee !== null && (
            <p className="text-sm" data-testid="booking-transport-fee">
              {t('place.fee', { amount: formatMoney(transportFee, format) })}
            </p>
          )}
        </>
      )}
    </section>
  );
}
