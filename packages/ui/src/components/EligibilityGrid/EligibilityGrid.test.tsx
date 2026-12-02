import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { FormatProvider } from '../../providers/format';
import { renderIntl } from '../../test/intl';
import {
  EligibilityGrid,
  type EligibilityGridCell,
  type EligibilityGridProps,
} from './EligibilityGrid';

// add-service-eligibility task 4.3 / 4.4 — the grid of AD-SVC-03 on a branch of two employees and two
// services (the component keeps no state: the screen's tests cover the dirty map).
const EMPLOYEES = [
  { id: 'aung', name: 'Ko Aung' },
  { id: 'thida', name: 'Ma Thida' },
];
const SERVICES = [
  { id: 'haircut', name: 'Haircut' },
  { id: 'shave', name: 'Shave' },
];
const OFF: EligibilityGridCell = {
  eligible: false,
  home: false,
  from: null,
  until: null,
  changed: false,
};
const CELLS: Record<string, EligibilityGridCell> = {
  'aung:haircut': {
    eligible: true,
    home: true,
    from: '2026-09-01',
    until: '2026-10-19',
    changed: false,
  },
  'aung:shave': { eligible: true, home: false, from: '2026-09-01', until: null, changed: false },
};

function grid(over: Partial<EligibilityGridProps> = {}) {
  const handlers = {
    onEligible: vi.fn(),
    onHome: vi.fn(),
    onTickRow: vi.fn(),
    onTickColumn: vi.fn(),
  };
  renderIntl(
    <FormatProvider locale="en" profile="app">
      <EligibilityGrid
        employees={EMPLOYEES}
        services={SERVICES}
        cellOf={(employee, service) => CELLS[`${employee}:${service}`] ?? OFF}
        editable
        {...handlers}
        {...over}
      />
    </FormatProvider>,
  );
  return handlers;
}

describe('EligibilityGrid (AD-SVC-03 · AD-CMP-04 · AD-CMP-07)', () => {
  it('shows the ticks, the Home mark and the dates of a ticked cell: from, and until when it ends', () => {
    grid();
    expect(
      screen.getByRole('checkbox', { name: 'Ko Aung can do Haircut' }).getAttribute('aria-checked'),
    ).toBe('true');
    expect(
      screen
        .getByRole('checkbox', { name: 'Ko Aung can do Haircut at home' })
        .getAttribute('aria-checked'),
    ).toBe('true');
    expect(
      screen.getByRole('checkbox', { name: 'Ma Thida can do Shave' }).getAttribute('aria-checked'),
    ).toBe('false');
    expect(screen.getAllByText(/from 01\/Sep\/2026/)).toHaveLength(2);
    expect(screen.getAllByText(/until 19\/Oct\/2026/)).toHaveLength(1);
  });

  it('enables Home only on a ticked cell', () => {
    grid();
    expect(
      screen
        .getByRole('checkbox', { name: 'Ko Aung can do Shave at home' })
        .hasAttribute('disabled'),
    ).toBe(false);
    expect(
      screen
        .getByRole('checkbox', { name: 'Ma Thida can do Shave at home' })
        .hasAttribute('disabled'),
    ).toBe(true);
  });

  it('reports a tick, a Home change and the whole-row and whole-column controls', () => {
    const { onEligible, onHome, onTickRow, onTickColumn } = grid();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ma Thida can do Haircut' }));
    expect(onEligible).toHaveBeenCalledWith('thida', 'haircut', true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ko Aung can do Shave at home' }));
    expect(onHome).toHaveBeenCalledWith('aung', 'shave', true);
    fireEvent.click(screen.getByRole('button', { name: 'Tick every service for Ma Thida' }));
    expect(onTickRow).toHaveBeenCalledWith('thida');
    fireEvent.click(screen.getByRole('button', { name: 'Tick every employee for Shave' }));
    expect(onTickColumn).toHaveBeenCalledWith('shave');
  });

  it('read-only: disabled boxes, no row or column control', () => {
    grid({ editable: false });
    for (const box of screen.getAllByRole('checkbox'))
      expect(box.hasAttribute('disabled')).toBe(true);
    expect(screen.queryByRole('button')).toBeNull();
    expect(
      screen.getByRole('checkbox', { name: 'Ko Aung can do Haircut' }).getAttribute('aria-checked'),
    ).toBe('true');
  });
});
