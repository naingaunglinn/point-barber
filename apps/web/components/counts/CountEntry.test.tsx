// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { StockCount } from '@point/shared';

import { countKeys } from '../../lib/counts/count.keys';
import { COUNT_IDS, HNIN_COUNTS, countOf } from '../../test/count-fixtures';
import { renderPos } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import { CATEGORIES, REASONS, STOCK_IDS, stockFetch } from '../../test/stock-fixtures';
import { mockViewport } from '../../test/viewport';

// add-stock-counts task 6.4 — spec "The count screen is a blind entry step" (AD-STK-05 · AD-LAY-06 · AD-FORM-04 ·
// CN5 ★ · owner D8): the lines grouped by category with empty fields and no system quantity, one PATCH with that
// line only on blur or Enter, one request per line in flight, the reason and the note behind "Add reason or note",
// and a failed save that keeps the typed value with its message.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => `/stock/counts/${COUNT_IDS.C1}`,
  useSearchParams: () => new URLSearchParams(),
}));
const { CountEntry } = await import('./CountEntry');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(360);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const bodyOf = (init: RequestInit | undefined) => JSON.parse(String(init?.body));
const quantity = (item: string) => screen.getByTestId(`count-quantity-${item}`) as HTMLInputElement;
const patches = (calls: ReturnType<typeof stockFetch>) =>
  calls.filter((call) => call.method === 'PATCH');

function setup(
  count = countOf(),
  extra: Parameters<typeof stockFetch>[1] = {},
  onStale = vi.fn(),
) {
  const calls = stockFetch(fetchMock, {
    'GET /product-categories': () => json(200, CATEGORIES),
    'GET /stock-adjustment-reasons': () => json(200, REASONS),
    ...extra,
  });
  const view = renderPos(<CountEntry count={count} onStale={onStale} />, { me: HNIN_COUNTS });
  // The page's own query holds the count; the queue reads a line's stored quantity from it at send time.
  view.client.setQueryData(countKeys.one(count.id), count);
  return { calls, onStale, ...view };
}

describe('CountEntry', () => {
  it('Scenario: lines under their category, empty fields, the progress and the hint', async () => {
    setup();
    expect(screen.getByText('0 / 3 counted')).toBeTruthy();
    expect(
      screen.getByText('Type what is on the shelf. The system quantity is shown at Review.'),
    ).toBeTruthy();
    await screen.findByText('Styling');
    expect(screen.getByText('Hair care')).toBeTruthy();
    expect(quantity(COUNT_IDS.I_POMADE).value).toBe('');
    expect(quantity(COUNT_IDS.I_SHAMPOO).value).toBe('');
    expect(screen.getByText('PMD-001')).toBeTruthy();
  });

  it('Scenario: No expected quantity is shown anywhere — even if a mapper leaked it', () => {
    // The strict schema allows a number in `expected_quantity`; the screen must never read it.
    const leaking = countOf({
      lines: {
        POMADE: { leak: true },
        HAIR_COLOUR_BLACK: { leak: true },
        SHAMPOO: { leak: true },
      },
    });
    expect(leaking.items.map((line) => line.expected_quantity)).toStrictEqual([5, 3, 3]);
    setup(leaking);
    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/System|Difference|Expected/);
    for (const field of screen.getAllByRole('textbox')) {
      expect((field as HTMLInputElement).value).toBe('');
    }
    expect(screen.queryByText('5')).toBeNull();
  });

  it('Scenario: Count Pomade — one PATCH with that line only on blur, the progress follows the answer', async () => {
    const after = countOf({ lines: { POMADE: { counted: 4 } }, updated_at: '2026-10-05T10:05:00.000+06:30' });
    const { calls, client } = setup(countOf(), {
      'PATCH /stock-counts/' + COUNT_IDS.C1 + '/items': () => json(200, after),
    });
    const field = quantity(COUNT_IDS.I_POMADE);
    fireEvent.change(field, { target: { value: '4' } });
    fireEvent.blur(field);
    await waitFor(() => expect(patches(calls)).toHaveLength(1));
    expect(bodyOf(patches(calls)[0]?.init)).toStrictEqual({
      items: [{ item_id: COUNT_IDS.I_POMADE, counted_quantity: 4 }],
    });
    await waitFor(() =>
      expect(client.getQueryData<StockCount>(countKeys.one(COUNT_IDS.C1))?.progress.counted).toBe(1),
    );
  });

  it('Enter saves the line and moves to the next field; the blur that follows sends nothing more', async () => {
    const after = countOf({ lines: { POMADE: { counted: 4 } } });
    const { calls } = setup(countOf(), {
      'PATCH /stock-counts/' + COUNT_IDS.C1 + '/items': () => json(200, after),
    });
    const field = quantity(COUNT_IDS.I_POMADE);
    field.focus();
    fireEvent.change(field, { target: { value: '4' } });
    fireEvent.submit(field.closest('form') as HTMLFormElement);
    expect(document.activeElement).toBe(quantity(COUNT_IDS.I_HAIR_COLOUR_BLACK));
    fireEvent.blur(field);
    await waitFor(() => expect(patches(calls)).toHaveLength(1));
  });

  it('leaving a field with no change sends nothing', () => {
    const { calls } = setup();
    fireEvent.blur(quantity(COUNT_IDS.I_POMADE));
    fireEvent.change(quantity(COUNT_IDS.I_POMADE), { target: { value: '' } });
    fireEvent.blur(quantity(COUNT_IDS.I_POMADE));
    expect(patches(calls)).toHaveLength(0);
  });

  it('emptying a counted line sends null (not counted again)', async () => {
    const { calls } = setup(countOf({ lines: { POMADE: { counted: 4 } } }), {
      'PATCH /stock-counts/' + COUNT_IDS.C1 + '/items': () => json(200, countOf()),
    });
    const field = quantity(COUNT_IDS.I_POMADE);
    expect(field.value).toBe('4');
    fireEvent.change(field, { target: { value: '' } });
    fireEvent.blur(field);
    await waitFor(() => expect(patches(calls)).toHaveLength(1));
    expect(bodyOf(patches(calls)[0]?.init).items[0]).toStrictEqual({
      item_id: COUNT_IDS.I_POMADE,
      counted_quantity: null,
    });
  });

  it('a value that is not a whole number, or above 100,000, is refused at the field and not sent', () => {
    const { calls } = setup();
    const field = quantity(COUNT_IDS.I_POMADE);
    fireEvent.change(field, { target: { value: '4.5' } });
    fireEvent.blur(field);
    expect(screen.getByText('This value has the wrong format.')).toBeTruthy();
    fireEvent.change(field, { target: { value: '100001' } });
    fireEvent.blur(field);
    expect(screen.getByText(/maximum 100000/)).toBeTruthy();
    expect(patches(calls)).toHaveLength(0);
    expect(field.value).toBe('100001');
  });

  it('CN5: a newer value of a line waits for the request in flight, then goes once; other lines do not wait', async () => {
    const release: (() => void)[] = [];
    const sent: unknown[] = [];
    const { calls } = setup(countOf(), {
      'PATCH /stock-counts/' + COUNT_IDS.C1 + '/items': (_url, init) =>
        new Promise<Response>((resolve) => {
          sent.push(bodyOf(init));
          release.push(() => resolve(json(200, countOf({ lines: { POMADE: { counted: 6 } } }))));
        }),
    });
    const pomade = quantity(COUNT_IDS.I_POMADE);
    fireEvent.change(pomade, { target: { value: '4' } });
    fireEvent.blur(pomade);
    fireEvent.change(pomade, { target: { value: '6' } });
    fireEvent.blur(pomade);
    // Another line goes out at once.
    const shampoo = quantity(COUNT_IDS.I_SHAMPOO);
    fireEvent.change(shampoo, { target: { value: '3' } });
    fireEvent.blur(shampoo);
    await waitFor(() => expect(patches(calls)).toHaveLength(2));
    expect(sent).toStrictEqual([
      { items: [{ item_id: COUNT_IDS.I_POMADE, counted_quantity: 4 }] },
      { items: [{ item_id: COUNT_IDS.I_SHAMPOO, counted_quantity: 3 }] },
    ]);
    await act(async () => {
      release[0]?.();
    });
    await waitFor(() => expect(patches(calls)).toHaveLength(3));
    expect(sent.at(-1)).toStrictEqual({
      items: [{ item_id: COUNT_IDS.I_POMADE, counted_quantity: 6 }],
    });
    await act(async () => {
      release.forEach((fn) => fn());
    });
  });

  it('Scenario: A failed save keeps the typed value with the message under the field', async () => {
    setup(countOf(), {
      'PATCH /stock-counts/' + COUNT_IDS.C1 + '/items': () =>
        json(500, problem(500, 'internal_error')),
    });
    const field = quantity(COUNT_IDS.I_POMADE);
    fireEvent.change(field, { target: { value: '4' } });
    fireEvent.blur(field);
    expect(await screen.findByText(/Something went wrong on the server/)).toBeTruthy();
    expect(field.value).toBe('4');
  });

  it('a refusal that means the count is closed asks the page to load it again', async () => {
    const { onStale } = setup(countOf(), {
      'PATCH /stock-counts/' + COUNT_IDS.C1 + '/items': () =>
        json(409, problem(409, 'invalid_transition', { context: { status: 2 } })),
    });
    const field = quantity(COUNT_IDS.I_POMADE);
    fireEvent.change(field, { target: { value: '4' } });
    fireEvent.blur(field);
    await waitFor(() => expect(onStale).toHaveBeenCalled());
  });

  it('Scenario: Add reason or note — a reason is saved with the line’s own quantity, a note alone keeps the reason', async () => {
    const stored = countOf({ lines: { POMADE: { counted: 4 } } });
    const { calls } = setup(stored, {
      'PATCH /stock-counts/' + COUNT_IDS.C1 + '/items': () =>
        json(200, countOf({ lines: { POMADE: { counted: 4, reason: 'LOST' } } })),
    });
    fireEvent.click(screen.getByTestId(`count-details-${COUNT_IDS.I_POMADE}`));
    fireEvent.click(await screen.findByRole('radio', { name: 'Lost' }));
    await waitFor(() => expect(patches(calls)).toHaveLength(1));
    expect(bodyOf(patches(calls)[0]?.init).items[0]).toStrictEqual({
      item_id: COUNT_IDS.I_POMADE,
      counted_quantity: 4,
      adjustment_reason_id: STOCK_IDS.LOST,
    });
  });

  it('a note is sent trimmed on blur; a blank note clears it (null)', async () => {
    const { calls } = setup(countOf({ lines: { POMADE: { counted: 4, note: 'old' } } }), {
      'PATCH /stock-counts/' + COUNT_IDS.C1 + '/items': () => json(200, countOf()),
    });
    const note = await screen.findByTestId(`count-note-${COUNT_IDS.I_POMADE}`);
    fireEvent.change(note, { target: { value: '  ' } });
    fireEvent.blur(note);
    await waitFor(() => expect(patches(calls)).toHaveLength(1));
    expect(bodyOf(patches(calls)[0]?.init).items[0].note).toBeNull();
  });
});
