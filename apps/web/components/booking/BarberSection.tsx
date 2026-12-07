'use client';

import { ChoiceGroup, type FieldError, Skeleton } from '@point/ui';
import { useTranslations } from 'next-intl';

// The barber section (AD-BKG-01 4 · D-BKG-22 · D-EMP-05 · owner #9 · add-staff-booking task 7.3): the barbers
// of the branch who may do every chosen service on the date (at home: `home_allowed`), from P1.EMP.09; a
// caller without `booking.create` for the branch sees only themself, already chosen. A barber chosen
// earlier who leaves the list is cleared, and the section says so.

export interface BarberOption {
  readonly id: string;
  readonly name: string;
}

export interface BarberSectionProps {
  /** undefined while the list loads. */
  readonly options: readonly BarberOption[] | undefined;
  readonly value: string;
  readonly onChange: (id: string) => void;
  readonly error?: FieldError | undefined;
  /** The caller books only themself (no `booking.create` for the branch). */
  readonly selfOnly: boolean;
  /** The barber chosen before left the list and was cleared. */
  readonly cleared: boolean;
}

export function BarberSection({
  options,
  value,
  onChange,
  error,
  selfOnly,
  cleared,
}: BarberSectionProps) {
  const t = useTranslations('booking.drawer.barber');
  return (
    <section className="grid gap-2" data-testid="booking-section-barber">
      {options === undefined ? (
        <Skeleton shape="text" count={2} />
      ) : (
        <ChoiceGroup
          label={t('label')}
          required
          options={options.map((option) => ({
            value: option.id,
            label: option.name,
            testId: `booking-barber-${option.id}`,
          }))}
          value={value === '' ? null : value}
          onChange={onChange}
          error={error}
        />
      )}
      {options?.length === 0 && !selfOnly && (
        <p className="text-sm text-muted-foreground" data-testid="booking-barber-empty">
          {t('empty')}
        </p>
      )}
      {cleared && (
        <p className="text-sm text-muted-foreground" data-testid="booking-barber-cleared">
          {t('cleared')}
        </p>
      )}
    </section>
  );
}
