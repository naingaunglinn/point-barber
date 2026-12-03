import { fireEvent, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { renderIntl } from '../../test/intl';
import type { ChoiceOption } from '../ChoiceGroup/ChoiceGroup';
import { CheckboxGroup } from './CheckboxGroup';

// ui-foundation "Several choices among a few options are check boxes" (AD-FORM-14 · AD-A11Y-04 · AD-A11Y-05 ·
// AD-VIS-07 · D-UI-01 · design D10): the branches of the employee form are the first use. Options are the
// ChoiceGroup's; the group is named, every row is 44 px, an error is linked to the group.
const PICK = 'Pick';
const OPTIONS: readonly ChoiceOption[] = [
  { value: 'b1', label: 'Point 1.0', testId: 'box-b1' },
  { value: 'b2', label: 'Point 2.0', testId: 'box-b2' },
  { value: 'b3', label: 'Point 3.0', testId: 'box-b3', disabled: true },
];

function Controlled({
  initial = [],
  onChange,
}: {
  readonly initial?: readonly string[];
  readonly onChange?: (values: readonly string[]) => void;
}) {
  const [values, setValues] = useState<readonly string[]>(initial);
  return (
    <CheckboxGroup
      label="Branches"
      options={OPTIONS}
      values={values}
      onChange={(next) => {
        setValues(next);
        onChange?.(next);
      }}
    />
  );
}

describe('CheckboxGroup', () => {
  it('Scenario: A named group of check boxes — one 44 px row per option, the ticked ones checked', () => {
    renderIntl(<Controlled initial={['b2']} />);
    const group = screen.getByRole('group', { name: 'Branches' });
    const boxes = within(group).getAllByRole('checkbox');
    expect(boxes.map((box) => box.getAttribute('aria-checked'))).toStrictEqual([
      'false',
      'true',
      'false',
    ]);
    for (const row of group.querySelectorAll('label')) expect(row.className).toContain('min-h-11');
  });

  it('Scenario: Ticking and unticking report the ticked values in the order of the options', () => {
    const onChange = vi.fn();
    renderIntl(<Controlled onChange={onChange} />);
    fireEvent.click(screen.getByTestId('box-b2'));
    fireEvent.click(screen.getByTestId('box-b1'));
    expect(onChange.mock.calls.map(([values]) => values)).toStrictEqual([['b2'], ['b1', 'b2']]);
    fireEvent.click(screen.getByTestId('box-b2'));
    expect(onChange).toHaveBeenLastCalledWith(['b1']);
  });

  it('a disabled option cannot be ticked', () => {
    const onChange = vi.fn();
    renderIntl(<Controlled onChange={onChange} />);
    fireEvent.click(screen.getByTestId('box-b3'));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('Scenario: Required with an error — the asterisk, the message under the group and aria-describedby', () => {
    renderIntl(
      <CheckboxGroup
        label="Branches"
        required
        options={OPTIONS}
        values={[]}
        onChange={vi.fn()}
        error={{ code: 'required' }}
      />,
    );
    expect(document.querySelector('[data-slot="required-mark"]')?.textContent).toBe('*');
    const group = screen.getByRole('group', { name: /Branches/ });
    for (const box of within(group).getAllByRole('checkbox')) {
      expect(box.getAttribute('aria-invalid')).toBe('true');
    }
    const message = document.getElementById(group.getAttribute('aria-describedby') ?? '');
    expect(message?.textContent).toBe('This field is required.');
  });

  it('is named by aria-label where a visible title already names it', () => {
    renderIntl(
      <CheckboxGroup aria-label="Pick" options={OPTIONS} values={[]} onChange={vi.fn()} />,
    );
    expect(screen.getByRole('group', { name: 'Pick' })).toBeTruthy();
  });

  it('shows the message the caller words for a code', () => {
    renderIntl(
      <CheckboxGroup
        label="Branches"
        options={OPTIONS}
        values={[]}
        onChange={vi.fn()}
        error={{ code: 'required', message: 'Choose at least one branch.' }}
      />,
    );
    expect(screen.getByText('Choose at least one branch.')).toBeTruthy();
  });
});
