// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AdjustmentReasonStatus, type AdjustmentReason } from '@point/shared';
import { toast } from '@point/ui';

import {
  ADJUSTMENT_REASON_PEOPLE,
  ADJUSTMENT_REASONS,
  SEEDED_REASONS,
} from '../../../../../test/adjustment-reason-fixtures';
import { renderPos, routeFetch } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';

// add-product-catalogue task 8.2 — spec "The adjustment reasons screen" (AD-SET-04 · AD-FORM-09 · AD-CMP-05 ·
// AD-PERM-02 · AD-STATE-01 / 04 · D-STK-05 · design D11): the rows in order with bilingual names and badges,
// Rename and Disable / Enable — no Delete, no Archive — the add / rename dialog, the reorder list, the
// read-only view, and the forbidden page for a holder of no reason code.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/settings/stock-adjustment-reasons',
  useSearchParams: () => new URLSearchParams(),
}));
const { AdjustmentReasonsScreen } = await import('./adjustment-reasons-screen');

const LIST = '/api/v1/stock-adjustment-reasons?status=0&status=1';
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const listOf = (
  items: readonly AdjustmentReason[],
  routes: Parameters<typeof routeFetch>[1] = {},
) => routeFetch(fetchMock, { [`GET ${LIST}`]: json(200, { items }), ...routes });
const names = () =>
  screen.queryAllByTestId(/^adjustment-reason-row-/).map((cell) => cell.textContent);
const sent = (method: string, path: string) => {
  const call = fetchMock.mock.calls.find(
    ([url, init]) => String(url) === path && init?.method === method,
  );
  return call === undefined ? undefined : (JSON.parse(String(call[1]?.body)) as unknown);
};
const itemOf = (reason: AdjustmentReason) =>
  screen.getByTestId(`adjustment-reason-row-${reason.id}`).closest('li') as HTMLElement;
const ready = () => screen.findByTestId(`adjustment-reason-row-${ADJUSTMENT_REASONS.lost.id}`);
const { damaged, lost, entryError, expired } = ADJUSTMENT_REASONS;

describe('Settings › Stock adjustment reasons — the list (task 8.2)', () => {
  it("Scenario: The admin's list — Damaged, Lost, Entry error in order, Rename and Disable on each, no Delete or Archive", async () => {
    listOf(SEEDED_REASONS);
    renderPos(<AdjustmentReasonsScreen />, { me: ADJUSTMENT_REASON_PEOPLE.kyawZin });
    await ready();
    expect(names()).toStrictEqual(['Damaged', 'Lost', 'Entry error']);
    for (const reason of SEEDED_REASONS) {
      const item = itemOf(reason);
      expect(within(item).getByRole('button', { name: 'Rename' })).toBeTruthy();
      expect(within(item).getByRole('button', { name: 'Disable' })).toBeTruthy();
      expect(within(item).queryByRole('button', { name: /Delete|Archive/ })).toBeNull();
    }
    expect(screen.getByTestId('adjustment-reason-new').textContent).toBe('Add reason');
    expect(screen.getAllByTestId('reorder-handle')).toHaveLength(3);
    // An ACTIVE reason has no badge (AD-CMP-05 master data).
    expect(
      screen.getByTestId('adjustment-reasons-list').querySelector('[data-slot="status-badge"]'),
    ).toBeNull();
    expect(screen.getByText(/A disabled reason is no longer offered/)).toBeTruthy();
  });

  it('shows the Myanmar names in Myanmar and Myanmar when the English name is empty', async () => {
    listOf([damaged, { ...lost, name_en: null }]);
    renderPos(<AdjustmentReasonsScreen />, {
      me: ADJUSTMENT_REASON_PEOPLE.kyawZin,
      locale: 'my',
    });
    await ready();
    expect(names()).toStrictEqual(['ပျက်စီး', 'ပျောက်']);
    cleanup();
    listOf([damaged, { ...lost, name_en: null }]);
    renderPos(<AdjustmentReasonsScreen />, { me: ADJUSTMENT_REASON_PEOPLE.kyawZin });
    await ready();
    expect(names()).toStrictEqual(['Damaged', 'ပျောက်']);
  });

  it('a disabled reason shows the muted badge and the Enable action, in its place', async () => {
    listOf([damaged, { ...lost, status: AdjustmentReasonStatus.INACTIVE }, entryError]);
    renderPos(<AdjustmentReasonsScreen />, { me: ADJUSTMENT_REASON_PEOPLE.kyawZin });
    await ready();
    expect(names()).toStrictEqual(['Damaged', 'Lost', 'Entry error']);
    expect(within(itemOf(lost)).getByText('Disabled')).toBeTruthy();
    expect(within(itemOf(lost)).getByRole('button', { name: 'Enable' })).toBeTruthy();
    expect(within(itemOf(damaged)).queryByText('Disabled')).toBeNull();
  });

  it('Scenario: Read-only — a branch-scope viewer and editor see the list and no write control', async () => {
    for (const me of [ADJUSTMENT_REASON_PEOPLE.viewer, ADJUSTMENT_REASON_PEOPLE.editor]) {
      listOf(SEEDED_REASONS);
      const { unmount } = renderPos(<AdjustmentReasonsScreen />, { me });
      await ready();
      expect(names()).toHaveLength(3);
      expect(screen.queryByTestId('adjustment-reason-new')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Rename' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Disable' })).toBeNull();
      expect(screen.queryByTestId('reorder-handle')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Save order' })).toBeNull();
      unmount();
    }
  });

  it('Scenario: a holder of no reason code — the forbidden page, nothing requested', () => {
    for (const me of [ADJUSTMENT_REASON_PEOPLE.hnin, ADJUSTMENT_REASON_PEOPLE.aung]) {
      const { unmount } = renderPos(<AdjustmentReasonsScreen />, { me });
      expect(screen.getByTestId('refused-page')).toBeTruthy();
      unmount();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a failed load shows the error with Retry; an empty list says so', async () => {
    routeFetch(fetchMock, { [`GET ${LIST}`]: json(500, problem(500, 'internal_error')) });
    const { unmount } = renderPos(<AdjustmentReasonsScreen />, {
      me: ADJUSTMENT_REASON_PEOPLE.kyawZin,
    });
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
    unmount();
    listOf([]);
    renderPos(<AdjustmentReasonsScreen />, { me: ADJUSTMENT_REASON_PEOPLE.kyawZin });
    expect(await screen.findByText('No reasons yet.')).toBeTruthy();
  });
});

describe('Settings › Stock adjustment reasons — Disable and Enable (task 8.2 · P6.RSN.04)', () => {
  it('Scenario: Disable from the list — POST …/status {status: 0}, then Lost shows the muted badge', async () => {
    const saved = vi.spyOn(toast, 'success');
    let status: number = AdjustmentReasonStatus.ACTIVE;
    listOf(SEEDED_REASONS, {
      [`GET ${LIST}`]: () => json(200, { items: [damaged, { ...lost, status }, entryError] }),
      [`POST /api/v1/stock-adjustment-reasons/${lost.id}/status`]: () => {
        status = AdjustmentReasonStatus.INACTIVE;
        return json(200, { ...lost, status });
      },
    });
    renderPos(<AdjustmentReasonsScreen />, { me: ADJUSTMENT_REASON_PEOPLE.kyawZin });
    await ready();
    fireEvent.click(within(itemOf(lost)).getByRole('button', { name: 'Disable' }));
    await waitFor(() => expect(saved).toHaveBeenCalledWith('Reason disabled'));
    expect(sent('POST', `/api/v1/stock-adjustment-reasons/${lost.id}/status`)).toStrictEqual({
      status: AdjustmentReasonStatus.INACTIVE,
    });
    await waitFor(() => expect(within(itemOf(lost)).getByText('Disabled')).toBeTruthy());
  });

  it('Enable sends {status: 1}', async () => {
    const saved = vi.spyOn(toast, 'success');
    listOf([damaged, { ...lost, status: AdjustmentReasonStatus.INACTIVE }], {
      [`POST /api/v1/stock-adjustment-reasons/${lost.id}/status`]: json(200, lost),
    });
    renderPos(<AdjustmentReasonsScreen />, { me: ADJUSTMENT_REASON_PEOPLE.kyawZin });
    await ready();
    fireEvent.click(within(itemOf(lost)).getByRole('button', { name: 'Enable' }));
    await waitFor(() => expect(saved).toHaveBeenCalledWith('Reason enabled'));
    expect(sent('POST', `/api/v1/stock-adjustment-reasons/${lost.id}/status`)).toStrictEqual({
      status: AdjustmentReasonStatus.ACTIVE,
    });
  });

  it('a refusal (the reason is used by a setting) shows in the alert and nothing changes', async () => {
    listOf(SEEDED_REASONS, {
      [`POST /api/v1/stock-adjustment-reasons/${damaged.id}/status`]: json(
        409,
        problem(409, 'reason_in_use_by_setting'),
      ),
    });
    renderPos(<AdjustmentReasonsScreen />, { me: ADJUSTMENT_REASON_PEOPLE.kyawZin });
    await ready();
    fireEvent.click(within(itemOf(damaged)).getByRole('button', { name: 'Disable' }));
    expect(await screen.findByTestId('adjustment-reasons-alert')).toBeTruthy();
    expect(within(itemOf(damaged)).queryByText('Disabled')).toBeNull();
  });
});

describe('Settings › Stock adjustment reasons — the order (task 8.2 · P6.RSN.05)', () => {
  it('Move up then Save order sends every id, a disabled one too, in the new order', async () => {
    const saved = vi.spyOn(toast, 'success');
    const items = [damaged, { ...lost, status: AdjustmentReasonStatus.INACTIVE }, entryError];
    listOf(items, {
      'PUT /api/v1/stock-adjustment-reasons/order': json(200, {
        items: [entryError, damaged, items[1]],
      }),
    });
    renderPos(<AdjustmentReasonsScreen />, { me: ADJUSTMENT_REASON_PEOPLE.kyawZin });
    await ready();
    fireEvent.click(within(itemOf(entryError)).getByRole('button', { name: 'Move up' }));
    fireEvent.click(within(itemOf(entryError)).getByRole('button', { name: 'Move up' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save order' }));
    await waitFor(() => expect(saved).toHaveBeenCalledWith('Order saved'));
    expect(sent('PUT', '/api/v1/stock-adjustment-reasons/order')).toStrictEqual({
      ids: [entryError.id, damaged.id, lost.id],
    });
  });

  it('a refused order stays in the alert', async () => {
    listOf(SEEDED_REASONS, {
      'PUT /api/v1/stock-adjustment-reasons/order': json(
        400,
        problem(400, 'validation', { errors: [{ field: 'ids', code: 'invalid_value' }] }),
      ),
    });
    renderPos(<AdjustmentReasonsScreen />, { me: ADJUSTMENT_REASON_PEOPLE.kyawZin });
    await ready();
    fireEvent.click(within(itemOf(entryError)).getByRole('button', { name: 'Move up' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save order' }));
    expect(await screen.findByTestId('adjustment-reasons-alert')).toBeTruthy();
  });
});

describe('Settings › Stock adjustment reasons — Add and Rename (task 8.2 · P6.RSN.02 / 03)', () => {
  it('Scenario: Add Expired — both names, POST, the toast, the dialog closes', async () => {
    const saved = vi.spyOn(toast, 'success');
    listOf(SEEDED_REASONS, { 'POST /api/v1/stock-adjustment-reasons': json(201, expired) });
    renderPos(<AdjustmentReasonsScreen />, { me: ADJUSTMENT_REASON_PEOPLE.kyawZin });
    fireEvent.click(await screen.findByTestId('adjustment-reason-new'));
    await screen.findByTestId('adjustment-reason-form');
    fireEvent.change(screen.getByTestId('adjustment-reason-name-mm'), {
      target: { value: 'သက်တမ်းကုန်' },
    });
    fireEvent.change(screen.getByTestId('adjustment-reason-name-en'), {
      target: { value: 'Expired' },
    });
    fireEvent.click(screen.getByTestId('adjustment-reason-save'));
    await waitFor(() => expect(saved).toHaveBeenCalledWith('Reason saved'));
    expect(sent('POST', '/api/v1/stock-adjustment-reasons')).toStrictEqual({
      name_mm: 'သက်တမ်းကုန်',
      name_en: 'Expired',
    });
    await waitFor(() => expect(screen.queryByTestId('adjustment-reason-form')).toBeNull());
  });

  it('a blank Myanmar name is refused at the field — nothing is sent', async () => {
    listOf(SEEDED_REASONS);
    renderPos(<AdjustmentReasonsScreen />, { me: ADJUSTMENT_REASON_PEOPLE.kyawZin });
    fireEvent.click(await screen.findByTestId('adjustment-reason-new'));
    await screen.findByTestId('adjustment-reason-form');
    fireEvent.click(screen.getByTestId('adjustment-reason-save'));
    await waitFor(() =>
      expect(
        within(screen.getByTestId('adjustment-reason-field-name_mm')).getByText(
          'This field is required.',
        ),
      ).toBeTruthy(),
    );
    expect(sent('POST', '/api/v1/stock-adjustment-reasons')).toBeUndefined();
  });

  it('Scenario: A taken name — the form stays open with already_exists under the name', async () => {
    listOf(SEEDED_REASONS, {
      'POST /api/v1/stock-adjustment-reasons': json(409, problem(409, 'already_exists')),
    });
    renderPos(<AdjustmentReasonsScreen />, { me: ADJUSTMENT_REASON_PEOPLE.kyawZin });
    fireEvent.click(await screen.findByTestId('adjustment-reason-new'));
    await screen.findByTestId('adjustment-reason-form');
    fireEvent.change(screen.getByTestId('adjustment-reason-name-mm'), {
      target: { value: 'ပျောက်' },
    });
    fireEvent.click(screen.getByTestId('adjustment-reason-save'));
    await waitFor(() =>
      expect(
        within(screen.getByTestId('adjustment-reason-field-name_mm')).getByText(
          'This already exists. Check the value and try again.',
        ),
      ).toBeTruthy(),
    );
    expect(screen.getByTestId('adjustment-reason-form')).toBeTruthy();
  });

  it('Rename sends only the changed name and expected_updated_at; Status is not in the dialog', async () => {
    listOf(SEEDED_REASONS, {
      [`PATCH /api/v1/stock-adjustment-reasons/${lost.id}`]: json(200, {
        ...lost,
        name_en: 'Lost or stolen',
      }),
    });
    renderPos(<AdjustmentReasonsScreen />, { me: ADJUSTMENT_REASON_PEOPLE.kyawZin });
    await ready();
    fireEvent.click(within(itemOf(lost)).getByRole('button', { name: 'Rename' }));
    await screen.findByTestId('adjustment-reason-form');
    expect(screen.queryByText('Status')).toBeNull();
    fireEvent.change(screen.getByTestId('adjustment-reason-name-en'), {
      target: { value: 'Lost or stolen' },
    });
    fireEvent.click(screen.getByTestId('adjustment-reason-save'));
    await waitFor(() =>
      expect(sent('PATCH', `/api/v1/stock-adjustment-reasons/${lost.id}`)).toStrictEqual({
        name_en: 'Lost or stolen',
        expected_updated_at: lost.updated_at,
      }),
    );
  });

  it('a 409 conflict keeps the input and offers Reload, which starts again from the stored reason', async () => {
    const stored = {
      ...lost,
      name_en: 'Lost (renamed)',
      updated_at: '2026-10-05T09:30:00.000+06:30',
    };
    let reads = 0;
    listOf(SEEDED_REASONS, {
      [`PATCH /api/v1/stock-adjustment-reasons/${lost.id}`]: json(409, problem(409, 'conflict')),
      [`GET ${LIST}`]: () =>
        json(200, { items: ++reads === 1 ? SEEDED_REASONS : [damaged, stored] }),
    });
    renderPos(<AdjustmentReasonsScreen />, { me: ADJUSTMENT_REASON_PEOPLE.kyawZin });
    await ready();
    fireEvent.click(within(itemOf(lost)).getByRole('button', { name: 'Rename' }));
    await screen.findByTestId('adjustment-reason-form');
    fireEvent.change(screen.getByTestId('adjustment-reason-name-en'), {
      target: { value: 'Mine' },
    });
    fireEvent.click(screen.getByTestId('adjustment-reason-save'));
    await screen.findByTestId('adjustment-reason-conflict');
    expect((screen.getByTestId('adjustment-reason-name-en') as HTMLInputElement).value).toBe(
      'Mine',
    );
    fireEvent.click(screen.getByTestId('adjustment-reason-reload'));
    await waitFor(() =>
      expect((screen.getByTestId('adjustment-reason-name-en') as HTMLInputElement).value).toBe(
        'Lost (renamed)',
      ),
    );
    expect(screen.queryByTestId('adjustment-reason-conflict')).toBeNull();
  });

  it('closing a dialog with edits asks "Discard changes?"', async () => {
    listOf(SEEDED_REASONS);
    renderPos(<AdjustmentReasonsScreen />, { me: ADJUSTMENT_REASON_PEOPLE.kyawZin });
    fireEvent.click(await screen.findByTestId('adjustment-reason-new'));
    await screen.findByTestId('adjustment-reason-form');
    fireEvent.change(screen.getByTestId('adjustment-reason-name-mm'), { target: { value: 'x' } });
    fireEvent.click(screen.getByTestId('adjustment-reason-cancel'));
    expect(await screen.findByText('Discard changes?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(screen.queryByTestId('adjustment-reason-form')).toBeNull());
  });
});
