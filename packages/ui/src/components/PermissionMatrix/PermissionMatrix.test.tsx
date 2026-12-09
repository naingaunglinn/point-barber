import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { renderIntl } from '../../test/intl';
import {
  PermissionMatrix,
  type PermissionMatrixGroup,
  type PermissionMatrixProps,
} from './PermissionMatrix';

// add-role-permission-matrix task 8.3 / 8.5 — the matrix of AD-PERM-06 / 07: a group heading, a row per module with
// View / Create / Update / Delete and the special boxes, the level tags and hints, the read-only form. The component
// keeps no state: the web screen's tests cover the set of ticked codes.
const box = (code: string, checked = false, ownLevel?: 'private') => ({
  code,
  label: code,
  checked,
  ...(ownLevel === undefined ? {} : { ownLevel }),
});
const TEAM: PermissionMatrixGroup = {
  group: 'team',
  label: 'Team',
  rows: [
    {
      module: 'employee',
      label: 'Employees',
      level: 'branch',
      cells: {
        view: box('employee.view', true),
        create: box('employee.create'),
        update: box('employee.update'),
        delete: box('employee.delete'),
      },
      special: [box('employee.rating_update', true), box('employee.documents', false, 'private')],
    },
    {
      module: 'role',
      label: 'Roles',
      level: 'mixed',
      cells: { view: box('role.view'), update: box('role.update') },
      special: [box('role.assign')],
    },
  ],
};

function matrix(over: Partial<PermissionMatrixProps> = {}) {
  const handlers = { onToggle: vi.fn(), onToggleRow: vi.fn(), onToggleGroup: vi.fn() };
  renderIntl(<PermissionMatrix caption="Roles" groups={[TEAM]} editable {...handlers} {...over} />);
  return handlers;
}

describe('PermissionMatrix', () => {
  it('Scenario: a row has its boxes under View · Create · Update · Delete and its special boxes, with the level tags', () => {
    matrix();
    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toStrictEqual([
      'Roles',
      'View',
      'Create',
      'Update',
      'Delete (archive)',
      'Special actions',
    ]);
    const row = within(screen.getByTestId('matrix-row-employee'));
    expect(row.getByTestId('matrix-cell-employee.view').getAttribute('aria-checked')).toBe('true');
    expect(row.getByTestId('matrix-cell-employee.create').getAttribute('aria-checked')).toBe(
      'false',
    );
    expect(row.getByText('Branch')).toBeTruthy();
    expect(
      within(screen.getByTestId('matrix-row-role')).getByText('Company + branch'),
    ).toBeTruthy();
  });

  it('Scenario: a blank cell stays blank — Roles has no Create or Delete box', () => {
    matrix();
    expect(screen.queryByTestId('matrix-cell-role.create')).toBeNull();
    expect(screen.queryByTestId('matrix-cell-role.delete')).toBeNull();
  });

  it('Scenario: the private box beside others has its own Private tag and the hint, the row tag stays Branch', () => {
    matrix();
    const documents = screen.getByTestId('matrix-cell-employee.documents').closest('label');
    expect(documents?.textContent).toContain('Private');
    expect(screen.getByText(/gives no access/)).toBeTruthy();
  });

  it('Scenario: ticking a box, a row and a group tell the screen', () => {
    const handlers = matrix();
    fireEvent.click(screen.getByTestId('matrix-cell-employee.create'));
    expect(handlers.onToggle).toHaveBeenCalledWith('employee.create', true);
    fireEvent.click(screen.getByTestId('matrix-cell-employee.view'));
    expect(handlers.onToggle).toHaveBeenCalledWith('employee.view', false);
    fireEvent.click(screen.getByTestId('matrix-row-all-employee'));
    expect(handlers.onToggleRow).toHaveBeenCalledWith('employee');
    fireEvent.click(screen.getByTestId('matrix-group-all-team'));
    expect(handlers.onToggleGroup).toHaveBeenCalledWith('team');
  });

  it('Scenario: read-only — the boxes are disabled and there is no Select all', () => {
    matrix({ editable: false });
    expect(screen.getByTestId('matrix-cell-employee.view').hasAttribute('disabled')).toBe(true);
    expect(screen.queryByTestId('matrix-row-all-employee')).toBeNull();
    expect(screen.queryByTestId('matrix-group-all-team')).toBeNull();
    expect(screen.getByTestId('matrix-cell-employee.view').getAttribute('aria-checked')).toBe(
      'true',
    );
  });

  it('Scenario: a row badge shows beside the row label, on that row only', () => {
    const [first, second] = TEAM.rows;
    if (first === undefined || second === undefined) throw new Error('fixture');
    matrix({
      groups: [
        {
          ...TEAM,
          rows: [first, { ...second, badge: { label: 'Company admin', testId: 'row-badge' } }],
        },
      ],
    });
    expect(within(screen.getByTestId('matrix-row-role')).getByTestId('row-badge').textContent).toBe(
      'Company admin',
    );
    expect(within(screen.getByTestId('matrix-row-employee')).queryByTestId('row-badge')).toBeNull();
  });
});
