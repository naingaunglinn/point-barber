'use client';

import { useMemo } from 'react';

import { formatTime } from '@point/shared';
import { ChoiceGroup } from '@point/ui';

// A time of day of a pattern segment (AD-FORM-15 · D-PLT-05 · add-schedule-patterns task 6.3): 5-minute steps
// shown 12-hour ("9:00 AM"), a searchable combobox of 288 times (AD-FORM-14). Its trigger carries the field's
// test id and each time `<test id>-<HH:MM>`; the options exist only while the list is open.

const TIMES = Array.from({ length: (24 * 60) / 5 }, (_, i) => {
  const hours = Math.floor((i * 5) / 60);
  const minutes = (i * 5) % 60;
  const value = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  return { value, label: formatTime(value, { locale: 'en' }) };
});

export function TimeField({
  label,
  value,
  onChange,
  invalidBy,
  testId,
}: Readonly<{
  /** The translated name of the field ("Mon — Start"). */
  label: string;
  value: string | null;
  onChange: (time: string) => void;
  /** The id of the message under the segment that marks this time invalid (AD-FORM-02). */
  invalidBy?: string;
  testId: string;
}>) {
  const options = useMemo(
    () => TIMES.map((time) => ({ ...time, testId: `${testId}-${time.value}` })),
    [testId],
  );
  return (
    <ChoiceGroup
      aria-label={label}
      options={options}
      value={value}
      onChange={onChange}
      {...(invalidBy === undefined ? {} : { invalidBy })}
      data-testid={testId}
    />
  );
}
