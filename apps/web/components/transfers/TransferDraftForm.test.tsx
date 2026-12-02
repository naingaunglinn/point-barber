// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StockTransferStatus } from '@point/shared';
import { Toaster } from '@point/ui';

import { renderPos } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import { STOCK_IDS, pickOf, stockFetch } from '../../test/stock-fixtures';
import { B3_PEOPLE, BRANCHES, TRANSFER_IDS, ZAW, transferOf } from '../../test/transfer-fixtures';
import { mockViewport } from '../../test/viewport';

// add-stock-transfers tasks 6.3 / 6.4 — spec "The transfers screens" (AD-STK-04 · AD-CONF-01 / 02 · AD-RSN-01 ·
// AD-FORM-04 · design D4 · D5 · D11 · TR9 = A): From / To / receiver / notes / lines through the picker with an
// empty quantity, Save with `expected_updated_at`, the errors at their fields, Send and Cancel behind their dialogs.
const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  // A dirty form's guard leaves through `replace` (its history entry), a clean one through `push`.
  useRouter: () => ({ push, replace: push, refresh: vi.fn() }),
  usePathname: () => '/stock/transfers/new',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('../../lib/session/branch', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../lib/session/branch')>();
  return {
    ...original,
    useBranch: () => ({ branchId: TRANSFER_IDS.B1, setBranchId: vi.fn(), startBranch: null }),
  };
});
const { TransferDraftForm } = await import('./TransferDraftForm');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  push.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(1280);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const POMADE = pickOf('POMADE', { quantity_on_hand: 2 });
const bodyOf = (init: RequestInit | undefined) => JSON.parse(String(init?.body));

function routes(extra: Parameters<typeof stockFetch>[1] = {}) {
  return stockFetch(fetchMock, {
    'GET /branches': () => json(200, BRANCHES),
    'GET /product-categories': () => json(200, { items: [] }),
    'GET /products/picker': () => json(200, { items: [POMADE] }),
    'GET /employees/pickable': () => json(200, B3_PEOPLE),
    ...extra,
  });
}

function open(transfer?: ReturnType<typeof transferOf>, onReload?: () => Promise<typeof transfer>) {
  return renderPos(
    <>
      <Toaster />
      <TransferDraftForm
        {...(transfer === undefined ? {} : { transfer })}
        {...(onReload === undefined ? {} : { onReload })}
      />
    </>,
    { me: ZAW, branchId: TRANSFER_IDS.B1 },
  );
}

async function addPomade() {
  fireEvent.click(await screen.findByTestId('transfer-add-product'));
  fireEvent.click(await screen.findByTestId(`picker-row-${STOCK_IDS.POMADE}`));
}

describe('The draft form — a new transfer', () => {
  it('Scenario: The quantity starts empty and Save stays refused until a quantity is typed', async () => {
    const calls = routes({ 'POST /stock-transfers': () => json(201, transferOf()) });
    open();
    // From is the branch chip's, only where Ko Zaw may draft; To lists the other branch.
    expect(await screen.findByTestId(`transfer-to-${TRANSFER_IDS.B3}`)).toBeTruthy();
    expect(screen.queryByTestId(`transfer-from-${TRANSFER_IDS.B3}`)).toBeNull();
    fireEvent.click(screen.getByTestId(`transfer-to-${TRANSFER_IDS.B3}`));
    fireEvent.click(screen.getByTestId('receiver-all'));
    await addPomade();
    const quantity = await screen.findByTestId(`transfer-quantity-${STOCK_IDS.POMADE}`);
    expect((quantity as HTMLInputElement).value).toBe('');
    fireEvent.click(screen.getByTestId('transfer-save'));
    expect(await screen.findByText('This field is required.')).toBeTruthy();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);

    fireEvent.change(quantity, { target: { value: '5' } });
    fireEvent.click(screen.getByTestId('transfer-save'));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true));
    const post = calls.find((call) => call.method === 'POST');
    expect(bodyOf(post?.init)).toStrictEqual({
      from_branch_id: TRANSFER_IDS.B1,
      to_branch_id: TRANSFER_IDS.B3,
      receiver_type: 2,
      receiver_employee_id: null,
      notes: null,
      items: [{ product_id: STOCK_IDS.POMADE, quantity_sent: 5 }],
    });
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/stock/transfers/${TRANSFER_IDS.T1}`));
  });

  it('Scenario: One person — the employee picker of the receiving branch, the chosen id is sent', async () => {
    const calls = routes({ 'POST /stock-transfers': () => json(201, transferOf()) });
    open();
    fireEvent.click(await screen.findByTestId(`transfer-to-${TRANSFER_IDS.B3}`));
    fireEvent.click(screen.getByTestId('receiver-one'));
    fireEvent.click(await screen.findByTestId(`receiver-person-${TRANSFER_IDS.AUNG}`));
    const pickable = calls.find((call) => call.url.pathname.endsWith('/employees/pickable'));
    expect(pickable?.url.searchParams.get('branch_id')).toBe(TRANSFER_IDS.B3);
    expect(pickable?.url.searchParams.get('date')).toBe('2026-10-05');
    await addPomade();
    fireEvent.change(await screen.findByTestId(`transfer-quantity-${STOCK_IDS.POMADE}`), {
      target: { value: '5' },
    });
    fireEvent.click(screen.getByTestId('transfer-save'));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true));
    expect(bodyOf(calls.find((call) => call.method === 'POST')?.init)).toMatchObject({
      receiver_type: 1,
      receiver_employee_id: TRANSFER_IDS.AUNG,
    });
  });

  it('Scenario: The picker is empty for a branch the caller cannot read — TR9 = A: the message and "All branch staff"', async () => {
    routes({ 'GET /employees/pickable': () => json(200, { items: [] }) });
    open();
    fireEvent.click(await screen.findByTestId(`transfer-to-${TRANSFER_IDS.B3}`));
    fireEvent.click(screen.getByTestId('receiver-one'));
    expect((await screen.findByTestId('receiver-none-visible')).textContent).toBe(
      'You can\'t see the staff of Point 3.0. Choose "All branch staff".',
    );
    // "All branch staff" stays on offer and clears the message.
    fireEvent.click(screen.getByTestId('receiver-all'));
    expect(screen.queryByTestId('receiver-none-visible')).toBeNull();
  });

  it('Scenario: A product already on a line is not added twice', async () => {
    routes();
    open();
    await addPomade();
    await screen.findByTestId(`transfer-line-${STOCK_IDS.POMADE}`);
    await addPomade();
    expect(screen.getAllByTestId(`transfer-line-${STOCK_IDS.POMADE}`)).toHaveLength(1);
    fireEvent.click(screen.getByTestId(`transfer-remove-${STOCK_IDS.POMADE}`));
    expect(screen.queryByTestId(`transfer-line-${STOCK_IDS.POMADE}`)).toBeNull();
  });

  it('Scenario: Nothing chosen — Save names what is missing and sends nothing', async () => {
    const calls = routes();
    open();
    await screen.findByTestId('transfer-save');
    fireEvent.click(screen.getByTestId('transfer-save'));
    expect(await screen.findByTestId('transfer-lines-error')).toBeTruthy();
    expect(screen.getAllByText('This field is required.').length).toBeGreaterThan(0);
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('Scenario: The API refuses the receiver — the message is under the receiver, the typed values stay', async () => {
    routes({
      'GET /employees/pickable': () => json(200, B3_PEOPLE),
      'POST /stock-transfers': () => json(422, problem(422, 'receiver_not_at_branch')),
    });
    open();
    fireEvent.click(await screen.findByTestId(`transfer-to-${TRANSFER_IDS.B3}`));
    fireEvent.click(screen.getByTestId('receiver-one'));
    fireEvent.click(await screen.findByTestId(`receiver-person-${TRANSFER_IDS.AUNG}`));
    await addPomade();
    const quantity = await screen.findByTestId(`transfer-quantity-${STOCK_IDS.POMADE}`);
    fireEvent.change(quantity, { target: { value: '5' } });
    fireEvent.click(screen.getByTestId('transfer-save'));
    expect(
      await screen.findByText('This person is not an active staff member of the receiving branch.'),
    ).toBeTruthy();
    expect((quantity as HTMLInputElement).value).toBe('5');
    expect(push).not.toHaveBeenCalled();
  });
});

describe('The draft form — a stored draft', () => {
  it('Scenario: Only the notes changed — one PATCH with expected_updated_at, no line request', async () => {
    const stored = transferOf();
    const calls = routes({
      ['PATCH /stock-transfers/' + stored.id]: () =>
        json(200, transferOf({ notes: 'Monday', updated_at: '2026-10-05T09:40:00.000+06:30' })),
    });
    open(stored);
    fireEvent.change(await screen.findByTestId('transfer-notes'), { target: { value: 'Monday' } });
    fireEvent.click(screen.getByTestId('transfer-save'));
    await waitFor(() => expect(calls.some((call) => call.method === 'PATCH')).toBe(true));
    expect(bodyOf(calls.find((call) => call.method === 'PATCH')?.init)).toStrictEqual({
      notes: 'Monday',
      expected_updated_at: stored.updated_at,
    });
    expect(calls.some((call) => call.method === 'PUT')).toBe(false);
  });

  it('Scenario: Header and lines changed — the PUT carries the updated_at the PATCH answered', async () => {
    const stored = transferOf();
    const after = '2026-10-05T09:40:00.000+06:30';
    const calls = routes({
      ['PATCH /stock-transfers/' + stored.id]: () =>
        json(200, transferOf({ notes: 'Monday', updated_at: after })),
      ['PUT /stock-transfers/' + stored.id + '/items']: () =>
        json(200, transferOf({ notes: 'Monday' })),
    });
    open(stored);
    fireEvent.change(await screen.findByTestId('transfer-notes'), { target: { value: 'Monday' } });
    fireEvent.change(screen.getByTestId(`transfer-quantity-${STOCK_IDS.POMADE}`), {
      target: { value: '4' },
    });
    fireEvent.click(screen.getByTestId('transfer-save'));
    await waitFor(() => expect(calls.some((call) => call.method === 'PUT')).toBe(true));
    expect(bodyOf(calls.find((call) => call.method === 'PUT')?.init)).toStrictEqual({
      items: [{ id: TRANSFER_IDS.L1, product_id: STOCK_IDS.POMADE, quantity_sent: 4 }],
      expected_updated_at: after,
    });
  });

  it('Scenario: A stale save — the alert and Reload, which puts the stored values back', async () => {
    const stored = transferOf();
    routes({ ['PATCH /stock-transfers/' + stored.id]: () => json(409, problem(409, 'conflict')) });
    const fresh = transferOf({
      notes: 'Changed elsewhere',
      updated_at: '2026-10-05T09:45:00.000+06:30',
    });
    const onReload = vi.fn(async () => fresh);
    open(stored, onReload);
    const notes = await screen.findByTestId('transfer-notes');
    fireEvent.change(notes, { target: { value: 'Monday' } });
    fireEvent.click(screen.getByTestId('transfer-save'));
    expect(
      await screen.findByText('Someone saved this just now. Reload to see the latest version.'),
    ).toBeTruthy();
    fireEvent.click(screen.getByTestId('transfer-reload'));
    await waitFor(() =>
      expect((screen.getByTestId('transfer-notes') as HTMLTextAreaElement).value).toBe(
        'Changed elsewhere',
      ),
    );
    expect(screen.queryByTestId('transfer-alert')).toBeNull();
  });

  it('Scenario: The API refuses the same branch — the message is under To', async () => {
    const stored = transferOf();
    routes({
      ['PATCH /stock-transfers/' + stored.id]: () => json(422, problem(422, 'same_branch')),
    });
    open(stored);
    fireEvent.change(await screen.findByTestId('transfer-notes'), { target: { value: 'Monday' } });
    fireEvent.click(screen.getByTestId('transfer-save'));
    expect(
      await screen.findByText("Choose a different branch. A transfer can't go to the same branch."),
    ).toBeTruthy();
  });

  it('Scenario: A duplicate line is refused at its line', async () => {
    const stored = transferOf();
    routes({
      ['PUT /stock-transfers/' + stored.id + '/items']: () =>
        json(409, { ...problem(409, 'duplicate_line'), context: { product_id: STOCK_IDS.POMADE } }),
    });
    open(stored);
    fireEvent.change(await screen.findByTestId(`transfer-quantity-${STOCK_IDS.POMADE}`), {
      target: { value: '4' },
    });
    fireEvent.click(screen.getByTestId('transfer-save'));
    expect(await screen.findByText('This product is already on another line.')).toBeTruthy();
  });
});

describe('Send and Cancel', () => {
  it('Scenario: Send asks with the consequence and only "Send transfer" sends it; the warning comes in one toast', async () => {
    const stored = transferOf();
    const calls = routes({
      ['POST /stock-transfers/' + stored.id + '/send']: () =>
        json(200, {
          ...transferOf({
            status: StockTransferStatus.SENT,
            updated_at: '2026-10-05T10:00:00.000+06:30',
          }),
          warnings: [
            {
              code: 'negative_stock',
              params: {
                branch_id: TRANSFER_IDS.B1,
                product_id: STOCK_IDS.POMADE,
                quantity_on_hand: -3,
              },
            },
          ],
        }),
    });
    open(stored);
    fireEvent.click(await screen.findByTestId('transfer-send'));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain('Send transfer');
    expect(dialog.textContent).toContain(
      "Stock leaves Point 1.0 now. You can't edit or cancel this transfer after sending.",
    );
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Go back' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(calls.some((call) => call.method === 'POST')).toBe(false);

    fireEvent.click(screen.getByTestId('transfer-send'));
    fireEvent.click(await screen.findByRole('button', { name: 'Send transfer' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true));
    expect(bodyOf(calls.find((call) => call.method === 'POST')?.init)).toStrictEqual({
      expected_updated_at: stored.updated_at,
    });
    expect(
      await screen.findByText('Transfer sent. Stock of Pomade at Point 1.0 is now −3.'),
    ).toBeTruthy();
  });

  it('Scenario: Send with unsaved edits asks to save first and sends nothing', async () => {
    const stored = transferOf();
    const calls = routes();
    open(stored);
    fireEvent.change(await screen.findByTestId('transfer-notes'), { target: { value: 'Monday' } });
    fireEvent.click(screen.getByTestId('transfer-send'));
    expect((await screen.findByTestId('transfer-save-first')).textContent).toBe(
      'Save your changes before sending.',
    );
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('Scenario: Cancel asks for a reason — a blank one is not sent, a typed one cancels the draft', async () => {
    const stored = transferOf();
    const calls = routes({
      ['POST /stock-transfers/' + stored.id + '/cancel']: () =>
        json(
          200,
          transferOf({
            status: StockTransferStatus.CANCELLED,
            cancelled_at: '2026-10-05T10:10:00.000+06:30',
          }),
        ),
    });
    open(stored);
    fireEvent.click(await screen.findByTestId('transfer-cancel'));
    const dialog = await screen.findByRole('alertdialog');
    const confirm = Array.from(dialog.querySelectorAll('button')).find(
      (button) => button.textContent === 'Cancel transfer',
    ) as HTMLElement;
    fireEvent.click(confirm);
    expect(await screen.findByText('Enter a reason.')).toBeTruthy();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
    fireEvent.change(dialog.querySelector('textarea') as HTMLTextAreaElement, {
      target: { value: 'Wrong branch' },
    });
    fireEvent.click(confirm);
    await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true));
    expect(bodyOf(calls.find((call) => call.method === 'POST')?.init)).toStrictEqual({
      reason: 'Wrong branch',
    });
  });

  it('Scenario: Actions the transfer does not offer are hidden', async () => {
    routes();
    open(transferOf({ actions: { can_edit: true, can_send: false, can_cancel: false } }));
    await screen.findByTestId('transfer-save');
    expect(screen.queryByTestId('transfer-send')).toBeNull();
    expect(screen.queryByTestId('transfer-cancel')).toBeNull();
  });
});
