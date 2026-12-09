import { fireEvent, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { renderIntl } from '../../test/intl';
import type { ChoiceOption } from '../ChoiceGroup/ChoiceGroup';
import { MultiSelect } from './MultiSelect';

// add-booking-calendar-views task 2.5 — the multi-select of the calendar's barber and status filters (AD-LIST-01 ·
// AD-CMP-04): a trigger with the name and the count, the options as check boxes in a popover, and `min` that keeps
// at least that many chosen.
const OPTIONS: readonly ChoiceOption[] = [
  { value: 'aung', label: 'Ko Aung', testId: 'opt-aung' },
  { value: 'min', label: 'Ko Min', testId: 'opt-min' },
  { value: 'zin', label: 'U Kyaw Zin', testId: 'opt-zin' },
];

function Controlled({
  initial = [],
  min,
  onChange,
}: {
  readonly initial?: readonly string[];
  readonly min?: number;
  readonly onChange?: (values: readonly string[]) => void;
}) {
  const [values, setValues] = useState<readonly string[]>(initial);
  return (
    <MultiSelect
      label="Barbers"
      options={OPTIONS}
      values={values}
      {...(min === undefined ? {} : { min })}
      data-testid="trigger"
      onChange={(next) => {
        setValues(next);
        onChange?.(next);
      }}
    />
  );
}

describe('MultiSelect', () => {
  it('Scenario: the trigger shows the name, then the count once some are chosen', () => {
    const view = renderIntl(<Controlled />);
    expect(screen.getByTestId('trigger').textContent).toBe('Barbers');
    view.unmount();
    renderIntl(<Controlled initial={['aung', 'min']} />);
    expect(screen.getByTestId('trigger').textContent).toBe('Barbers · 2');
  });

  it('Scenario: opening shows the options as check boxes; ticking reports the values in option order', () => {
    const onChange = vi.fn();
    renderIntl(<Controlled onChange={onChange} />);
    fireEvent.click(screen.getByTestId('trigger'));
    fireEvent.click(screen.getByTestId('opt-zin'));
    fireEvent.click(screen.getByTestId('opt-aung'));
    expect(onChange).toHaveBeenLastCalledWith(['aung', 'zin']);
    expect(screen.getByTestId('trigger').textContent).toBe('Barbers · 2');
  });

  it('Scenario: min = 1 keeps the last ticked option ticked', () => {
    const onChange = vi.fn();
    renderIntl(<Controlled initial={['aung']} min={1} onChange={onChange} />);
    fireEvent.click(screen.getByTestId('trigger'));
    fireEvent.click(screen.getByTestId('opt-aung'));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByTestId('opt-aung').getAttribute('aria-checked')).toBe('true');
  });
});
