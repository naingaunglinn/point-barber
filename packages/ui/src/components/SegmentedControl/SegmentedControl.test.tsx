import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { renderIntl } from '../../test/intl';
import { SegmentedControl, type SegmentedOption } from './SegmentedControl';

// add-booking-calendar-views task 2.1 — the segmented control of AD-CMP-03 (Day / Week / List): a named group, the
// chosen option pressed, a press on another option reports it, a press on the chosen one reports nothing, and no
// more than 4 options are drawn.
const VIEW = 'View';
const FIVE = 'Five';
const OPTIONS: readonly SegmentedOption[] = [
  { value: 'day', label: 'Day', testId: 'seg-day' },
  { value: 'week', label: 'Week', testId: 'seg-week' },
  { value: 'list', label: 'List', testId: 'seg-list' },
];

describe('SegmentedControl', () => {
  it('Scenario: a named group of buttons, only the chosen one pressed', () => {
    renderIntl(
      <SegmentedControl aria-label={VIEW} options={OPTIONS} value="week" onChange={vi.fn()} />,
    );
    expect(screen.getByRole('group', { name: VIEW })).toBeTruthy();
    expect(screen.getByTestId('seg-week').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('seg-day').getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByTestId('seg-list').getAttribute('aria-pressed')).toBe('false');
  });

  it('Scenario: choosing another option reports its value; the chosen one reports nothing', () => {
    const onChange = vi.fn();
    renderIntl(
      <SegmentedControl aria-label={VIEW} options={OPTIONS} value="day" onChange={onChange} />,
    );
    fireEvent.click(screen.getByTestId('seg-day'));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('seg-list'));
    expect(onChange).toHaveBeenCalledExactlyOnceWith('list');
  });

  it('Scenario: never more than 4 options (AD-CMP-03)', () => {
    const five = ['a', 'b', 'c', 'd', 'e'].map((value) => ({ value, label: value.toUpperCase() }));
    renderIntl(<SegmentedControl aria-label={FIVE} options={five} value="a" onChange={vi.fn()} />);
    expect(screen.getAllByRole('button')).toHaveLength(4);
  });
});
