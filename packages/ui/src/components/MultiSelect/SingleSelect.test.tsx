import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { renderIntl } from '../../test/intl';
import type { ChoiceOption } from '../ChoiceGroup/ChoiceGroup';
import { SingleSelect } from './SingleSelect';

// add-booking-calendar-views task 2.1 — the employee select of the Week and Barber views: the trigger shows the
// chosen option, the options open as radio rows, choosing reports the value and closes the popover.
const OPTIONS: readonly ChoiceOption[] = [
  { value: 'aung', label: 'Ko Aung', testId: 'opt-aung' },
  { value: 'min', label: 'Ko Min', testId: 'opt-min' },
];

describe('SingleSelect', () => {
  it('Scenario: the trigger names the select and shows the chosen option', () => {
    renderIntl(
      <SingleSelect
        label="Barber"
        options={OPTIONS}
        value="min"
        onChange={vi.fn()}
        data-testid="t"
      />,
    );
    expect(screen.getByTestId('t').textContent).toBe('Ko Min');
    expect(screen.getByRole('button', { name: 'Barber: Ko Min' })).toBeTruthy();
  });

  it('Scenario: nothing chosen shows the name of the select', () => {
    renderIntl(
      <SingleSelect
        label="Barber"
        options={OPTIONS}
        value={null}
        onChange={vi.fn()}
        data-testid="t"
      />,
    );
    expect(screen.getByTestId('t').textContent).toBe('Barber');
  });

  it('Scenario: choosing an option reports it and closes the popover', () => {
    const onChange = vi.fn();
    renderIntl(
      <SingleSelect
        label="Barber"
        options={OPTIONS}
        value="aung"
        onChange={onChange}
        data-testid="t"
      />,
    );
    fireEvent.click(screen.getByTestId('t'));
    fireEvent.click(screen.getByTestId('opt-min'));
    expect(onChange).toHaveBeenCalledExactlyOnceWith('min');
    expect(screen.queryByTestId('opt-min')).toBeNull();
  });
});
