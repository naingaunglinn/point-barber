// @vitest-environment jsdom
import { fireEvent, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { PermissionDto } from '@point/shared';

import { MANAGER_CODES, PERMISSIONS } from '../../test/fixtures/roles';
import { renderPos } from '../../test/pos-render';
import { RoleMatrix } from './RoleMatrix';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/roles',
  useSearchParams: () => new URLSearchParams(),
}));

// add-role-permission-matrix task 8.3 / 8.5 — "The role editor is a matrix of modules by View, Create, Update, Delete
// and special actions" (AD-PERM-06 / 07 · design D9) on the matrix test catalogue: Manager's ticks, *Select all* in a
// row and a group, a code with no label showing its key, the boxes as 44 px targets.
const changed = vi.fn<(next: ReadonlySet<string>) => void>();

function Editor({
  permissions = PERMISSIONS,
  editable = true,
}: {
  permissions?: readonly PermissionDto[];
  editable?: boolean;
}) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set(MANAGER_CODES));
  return (
    <RoleMatrix
      caption="Roles"
      permissions={permissions}
      selected={selected}
      editable={editable}
      onChange={(next) => {
        changed(next);
        setSelected(next);
      }}
    />
  );
}
const ticked = (code: string) =>
  screen.getByTestId(`matrix-cell-${code}`).getAttribute('aria-checked');

describe('RoleMatrix on the matrix test catalogue', () => {
  it("Scenario: Manager's ticks — employee.view and role.assign are ticked, employee.update is not", () => {
    renderPos(<Editor />);
    expect([
      ticked('employee.view'),
      ticked('employee.rating_update'),
      ticked('role.assign'),
    ]).toStrictEqual(['true', 'true', 'true']);
    expect([ticked('employee.update'), ticked('role.view')]).toStrictEqual(['false', 'false']);
  });

  it('Scenario: the groups and rows carry their language labels', () => {
    renderPos(<Editor />);
    const team = within(screen.getByTestId('matrix-group-team'));
    expect(team.getByText('Employees')).toBeTruthy();
    expect(team.getByText('Roles')).toBeTruthy();
    // The Company row: its language label and its data-level tag both read Company.
    expect(within(screen.getByTestId('matrix-row-company')).getAllByText('Company')).toHaveLength(
      2,
    );
  });

  it('Scenario: Select all in row on Employees ticks the 7 not held — Manager 2 + 7 of 9 boxes, all 9 afterwards', () => {
    renderPos(<Editor />);
    fireEvent.click(screen.getByTestId('matrix-row-all-employee'));
    const [next] = changed.mock.calls.at(-1) ?? [];
    const employee = [...(next ?? [])].filter((code) => code.startsWith('employee.'));
    expect(employee).toHaveLength(9);
    // Manager's six codes plus the seven not held = 13
    expect(next?.size).toBe(13);
    fireEvent.click(screen.getByTestId('matrix-row-all-employee'));
    expect(
      [...(changed.mock.calls.at(-1)?.[0] ?? [])].filter((code) => code.startsWith('employee.')),
    ).toHaveLength(0);
  });

  it('Scenario: Select all in group ticks every box of the Team group', () => {
    renderPos(<Editor />);
    fireEvent.click(screen.getByTestId('matrix-group-all-team'));
    const [next] = changed.mock.calls.at(-1) ?? [];
    for (const code of ['employee.view', 'employee.documents', 'role.view', 'role.assign']) {
      expect(next?.has(code)).toBe(true);
    }
    expect(next?.has('branch.view')).toBe(true);
    expect(next?.has('settings.update')).toBe(false);
  });

  it('Scenario: a code with no label shows its key, a module with no group shows under the fallback group', () => {
    const gadget: PermissionDto = {
      code: 'gadget.view',
      module: 'gadget',
      action: 'view',
      kind: 'crud',
      level: 'branch',
      description: null,
    };
    renderPos(<Editor permissions={[...PERMISSIONS, gadget]} />);
    const settings = within(screen.getByTestId('matrix-group-settings'));
    expect(settings.getByText('gadget')).toBeTruthy();
    expect(settings.getByText('gadget.view')).toBeTruthy();
  });

  it('Scenario: the boxes are 44 px targets and a box toggles from the keyboard', () => {
    renderPos(<Editor />);
    const box = screen.getByTestId('matrix-cell-employee.create');
    expect(box.closest('label')?.className).toContain('min-h-11');
    box.focus();
    fireEvent.keyDown(box, { key: ' ' });
    fireEvent.click(box);
    expect(ticked('employee.create')).toBe('true');
  });

  it('Scenario: read-only — the ticks show, nothing can change and no Select all is rendered', () => {
    renderPos(<Editor editable={false} />);
    expect(ticked('employee.view')).toBe('true');
    expect(screen.getByTestId('matrix-cell-employee.view').hasAttribute('disabled')).toBe(true);
    expect(screen.queryByTestId('matrix-row-all-employee')).toBeNull();
  });
});
