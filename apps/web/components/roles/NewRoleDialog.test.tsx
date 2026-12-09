// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import { ROLES, ROLE_PEOPLE, roleOf } from '../../test/fixtures/roles';
import { NewRoleDialog } from './NewRoleDialog';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/roles',
  useSearchParams: () => new URLSearchParams(),
}));

// add-role-permission-matrix task 7.4 — "A new role and an archive are asked for in dialogs" (AD-FORM-01 / 06 ·
// P1.RL.02 · design D9): *Create* sends one `POST /v1/roles` with an empty set and hands the role to the screen, the taken
// name stays in the dialog under *Name* as `role.field.nameTaken`, a Zawgyi name is converted with the shared note, and a
// closed dialog with edits asks "Discard changes?".
const CREATE = 'POST /api/v1/roles';
const fetchMock = vi.fn<typeof fetch>();
const onClose = vi.fn();
const onCreated = vi.fn();

beforeEach(() => {
  onClose.mockReset();
  onCreated.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const input = (testId: string) => screen.getByTestId(testId) as HTMLInputElement;
const type = (testId: string, value: string) =>
  fireEvent.change(input(testId), { target: { value } });
const open = () =>
  renderPos(<NewRoleDialog onClose={onClose} onCreated={onCreated} />, {
    me: ROLE_PEOPLE.kyawZin,
  });
const bodyOf = (call: number): unknown => {
  const init = fetchMock.mock.calls[call]?.[1];
  return JSON.parse(String(init?.body));
};

describe('New role dialog', () => {
  it('Scenario: Create and continue — one POST with permission_codes = [], the toast, and the editor opens', async () => {
    const created = roleOf({ id: ROLES.cashier.id, name_mm: 'ငွေကိုင်', name_en: 'Cashier' });
    routeFetch(fetchMock, { [CREATE]: json(201, created) });
    open();
    expect(screen.queryByTestId('matrix-cell-role.view')).toBeNull();
    type('role-name_mm', 'ငွေကိုင်');
    type('role-name_en', 'Cashier');
    fireEvent.click(screen.getByTestId('role-new-create'));
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(onCreated.mock.calls[0]?.[0]).toMatchObject({ id: created.id });
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
    expect(bodyOf(0)).toStrictEqual({
      name_mm: 'ငွေကိုင်',
      name_en: 'Cashier',
      permission_codes: [],
    });
  });

  it('Scenario: the name is taken — the dialog stays open and shows role.field.nameTaken under Name', async () => {
    routeFetch(fetchMock, {
      [CREATE]: json(
        409,
        problem(409, 'already_exists', {
          context: { field: 'name_mm', existing_id: ROLES.manager.id },
        }),
      ),
    });
    open();
    type('role-name_mm', 'မန်နေဂျာ');
    fireEvent.click(screen.getByTestId('role-new-create'));
    const field = await screen.findByTestId('role-field-name_mm');
    await waitFor(() =>
      expect(field.textContent).toContain('A role with this name already exists.'),
    );
    expect(onCreated).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('role-new-form')).toBeTruthy();
  });

  it('Scenario: an empty Myanmar name sends nothing and marks the field', async () => {
    open();
    fireEvent.click(screen.getByTestId('role-new-create'));
    await waitFor(() => expect(input('role-name_mm').getAttribute('aria-invalid')).toBe('true'));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Scenario: the fields stop at 100 characters for a name and 1,000 for the description', () => {
    open();
    expect(input('role-name_mm').maxLength).toBe(100);
    expect(input('role-name_en').maxLength).toBe(100);
    expect(input('role-description_mm').maxLength).toBe(1000);
  });

  it('Scenario: a Zawgyi name is converted on blur, with the shared note', () => {
    open();
    type('role-name_mm', 'ျမန္မာ');
    fireEvent.blur(input('role-name_mm'));
    expect(input('role-name_mm').value).not.toBe('ျမန္မာ');
    expect(
      screen.getByTestId('role-field-name_mm').querySelector('[data-slot="zawgyi-notice"]'),
    ).not.toBeNull();
  });

  it('Scenario: Cancel with nothing typed closes; after typing it asks "Discard changes?"', () => {
    open();
    fireEvent.click(screen.getByTestId('role-new-cancel'));
    expect(onClose).toHaveBeenCalledTimes(1);
    onClose.mockReset();
    type('role-name_en', 'Cashier');
    fireEvent.click(screen.getByTestId('role-new-cancel'));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText('Discard changes?')).toBeTruthy();
    fireEvent.click(screen.getByText('Keep editing'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('role-new-cancel'));
    fireEvent.click(screen.getByText('Discard'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
