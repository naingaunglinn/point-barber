// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BranchClosure, ClosureResult } from '@point/shared';
import { toast } from '@point/ui';

import { BRANCH_IDS } from '../../../../../../test/branch-fixtures';
import { renderPos, routeFetch, type Route } from '../../../../../../test/pos-render';
import { json, problem } from '../../../../../../test/render';
import {
  CLOSURES,
  closureOf,
  maHnin,
  overviewOf,
  weekOf,
} from '../../../../../../test/website-fixtures';

// add-website-management task 7.5 — spec "The branch screen keeps the public card, the weekly hours and the
// closures" · "Bookings inside a closure are listed, never cancelled" · "A closure is edited according to its
// state" · "Deleting a closure archives it only while no past day changes" (P8.WEB.05 – 08 · owner F8 / WM4 ★ /
// WM9 = A · AD-CONF-01 / 02): the list with states, *Show past and deleted*, the add / edit dialog, *End today*
// and *Delete* through the confirm step, the affected-bookings panel and the refusals. Today is Monday
// 05/Oct/2026 (the scenario day), so 04/Oct – 07/Oct is current and 12/Oct – 13/Oct upcoming.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => '/website/branches/x',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('../../../../../../lib/session/navigate', () => ({
  navigation: { assign: vi.fn(), open: vi.fn() },
}));
const { WebsiteBranchScreen } = await import('./branch-screen');

const B3 = BRANCH_IDS.B3;
const LIST = `/api/v1/website/closures?branch_id=${B3}&limit=100`;
const LIST_ALL = `${LIST}&include_archived=true&from=2000-01-01`;
const page = (items: BranchClosure[]) => json(200, { items, next_cursor: null, total: null });
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function openClosures(routes: Record<string, Route> = {}) {
  routeFetch(fetchMock, {
    'GET /api/v1/website': json(200, overviewOf()),
    [`GET /api/v1/website/branches/${B3}/hours`]: json(200, weekOf()),
    [`GET ${LIST}`]: page([CLOSURES.current, CLOSURES.upcoming]),
    ...routes,
  });
  return renderPos(<WebsiteBranchScreen id={B3} />, { me: maHnin() });
}
const sent = (method: string) => {
  const call = fetchMock.mock.calls.find(([, init]) => init?.method === method);
  return { url: String(call?.[0]), body: JSON.parse(String(call?.[1]?.body ?? 'null')) as unknown };
};
const rowOf = (closure: BranchClosure) => screen.getByTestId(`website-closure-row-${closure.id}`);
const typeDate = (label: string, text: string) => {
  const input = screen.getByRole('textbox', { name: new RegExp(label) });
  fireEvent.change(input, { target: { value: text } });
  fireEvent.blur(input);
};

const BOOKINGS: ClosureResult['affected_bookings'] = [
  {
    booking_id: '0199a3f2-0000-7000-800d-000000000001',
    starts_at: '2026-10-13T14:00:00.000+06:30',
    booked_employee: { id: '0199a3f2-0000-7000-8003-00000000e004', display_name: 'Ko Aung' },
    customer_name: 'Ma Su',
    customer_phone: '+959111111111',
  },
  {
    booking_id: '0199a3f2-0000-7000-800d-000000000002',
    starts_at: '2026-10-13T16:00:00.000+06:30',
    booked_employee: { id: '0199a3f2-0000-7000-8003-00000000e005', display_name: 'Ko Min' },
    customer_name: 'Ko Phyo',
    customer_phone: '+959222222222',
  },
];

describe('the closures list', () => {
  it('Scenario: current and upcoming, each with its dates, state and notice', async () => {
    openClosures();
    const list = await screen.findByTestId('website-closures-list');
    const rows = within(list).getAllByRole('listitem');
    expect(
      rows.map((item) => item.querySelector('[data-testid="website-closure-dates"]')?.textContent),
    ).toStrictEqual(['04/Oct/2026 – 07/Oct/2026', '12/Oct/2026 – 13/Oct/2026']);
    expect(within(rowOf(CLOSURES.current)).getByTestId('website-closure-state').textContent).toBe(
      'Current',
    );
    expect(within(rowOf(CLOSURES.upcoming)).getByTestId('website-closure-state').textContent).toBe(
      'Upcoming',
    );
    expect(within(rowOf(CLOSURES.upcoming)).getByText('Closed (test)')).toBeTruthy();
  });

  it('Scenario: Show past and deleted — an ended closure joins the list and has no action', async () => {
    openClosures({
      [`GET ${LIST_ALL}`]: page([CLOSURES.ended, CLOSURES.current, CLOSURES.upcoming]),
    });
    await screen.findByTestId('website-closures-list');
    fireEvent.click(screen.getByTestId('website-closures-all'));
    await within(await screen.findByTestId('website-closures-list')).findByText(
      '01/Oct/2026 – 02/Oct/2026',
    );
    const ended = rowOf(CLOSURES.ended);
    expect(within(ended).getByTestId('website-closure-state').textContent).toBe('Ended');
    expect(within(ended).queryByRole('button')).toBeNull();
  });

  it('no closure — the empty state', async () => {
    openClosures({ [`GET ${LIST}`]: page([]) });
    expect(await screen.findByText('There are no closures.')).toBeTruthy();
  });

  it('Scenario: Delete is offered on an upcoming closure and on one starting today, End today only on a current one that goes on', async () => {
    const today = closureOf({
      id: '0199a3f2-0000-7000-800c-000000000004',
      start_date: '2026-10-05',
      end_date: '2026-10-05',
      state: 'current',
    });
    openClosures({ [`GET ${LIST}`]: page([CLOSURES.current, today, CLOSURES.upcoming]) });
    await screen.findByTestId('website-closures-list');
    const buttons = (closure: BranchClosure) =>
      within(rowOf(closure))
        .queryAllByRole('button')
        .map((button) => button.textContent);
    expect(buttons(CLOSURES.current)).toStrictEqual(['Edit', 'End today']);
    expect(buttons(today)).toStrictEqual(['Edit', 'Delete']);
    expect(buttons(CLOSURES.upcoming)).toStrictEqual(['Edit', 'Delete']);
  });
});

describe('add and edit', () => {
  it('Scenario: A closure with bookings — saved, the dialog closes and the two bookings are listed', async () => {
    const success = vi.spyOn(toast, 'success').mockImplementation(() => undefined);
    const created = closureOf({ id: '0199a3f2-0000-7000-800c-000000000009' });
    const result: ClosureResult = {
      closure: created,
      affected_bookings: BOOKINGS,
      warnings: [{ code: 'bookings_in_closure', params: { count: 2 } }],
    };
    openClosures({ 'POST /api/v1/website/closures': json(201, result) });
    fireEvent.click(await screen.findByTestId('website-closure-add'));
    const dialog = await screen.findByRole('dialog');
    typeDate('Start date', '12/10/2026');
    typeDate('End date', '13/10/2026');
    fireEvent.change(within(dialog).getByTestId('closure-notice-mm'), {
      target: { value: 'ပိတ်ရက် (စမ်းသပ်)' },
    });
    fireEvent.change(within(dialog).getByTestId('closure-notice-en'), {
      target: { value: 'Closed (test)' },
    });
    fireEvent.click(within(dialog).getByTestId('closure-save'));
    await waitFor(() => expect(success).toHaveBeenCalled());
    expect(sent('POST').body).toStrictEqual({
      branch_id: B3,
      start_date: '2026-10-12',
      end_date: '2026-10-13',
      notice_mm: 'ပိတ်ရက် (စမ်းသပ်)',
      notice_en: 'Closed (test)',
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((await screen.findByTestId('website-affected-message')).textContent).toBe(
      'Saved. 2 bookings fall on these dates — call the customers to move or cancel them.',
    );
    expect(
      within(screen.getByTestId('website-affected-list'))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toStrictEqual([
      '13/Oct/2026 2:00 PM · Ko Aung · Ma Su',
      '13/Oct/2026 4:00 PM · Ko Min · Ko Phyo',
    ]);
  });

  it('a booking without the customer (no booking code) lists the time and the barber only; truncated says how many', async () => {
    const [first] = BOOKINGS;
    const result: ClosureResult = {
      closure: CLOSURES.upcoming,
      affected_bookings: [{ ...first!, customer_name: undefined, customer_phone: undefined }],
      warnings: [
        { code: 'bookings_in_closure', params: { count: 101 } },
        { code: 'truncated', params: { shown: 100, total: 101 } },
      ],
    };
    openClosures({ [`PATCH /api/v1/website/closures/${CLOSURES.upcoming.id}`]: json(200, result) });
    fireEvent.click(
      within(await screen.findByTestId('website-closures-list')).getAllByTestId(
        'website-closure-edit',
      )[1]!,
    );
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByTestId('closure-notice-mm'), {
      target: { value: 'ပြင်ပြီး' },
    });
    fireEvent.click(within(dialog).getByTestId('closure-save'));
    expect((await screen.findByTestId('website-affected-list')).textContent).toBe(
      '13/Oct/2026 2:00 PM · Ko Aung',
    );
    expect(screen.getByTestId('website-affected-message').textContent).toContain('101 bookings');
    expect(screen.getByTestId('website-affected-truncated').textContent).toBe(
      'Showing the first 100 of 101 bookings.',
    );
    expect(sent('PATCH').body).toStrictEqual({
      notice_mm: 'ပြင်ပြီး',
      expected_updated_at: CLOSURES.upcoming.updated_at,
    });
  });

  it('Scenario: A closure that has started — its start date cannot be changed', async () => {
    openClosures();
    fireEvent.click(
      within(await screen.findByTestId('website-closures-list')).getAllByTestId(
        'website-closure-edit',
      )[0]!,
    );
    await screen.findByRole('dialog');
    expect((screen.getByRole('textbox', { name: /Start date/ }) as HTMLInputElement).disabled).toBe(
      true,
    );
    expect((screen.getByRole('textbox', { name: /End date/ }) as HTMLInputElement).disabled).toBe(
      false,
    );
  });

  it('an edit that changes nothing sends nothing and closes', async () => {
    openClosures();
    fireEvent.click(
      within(await screen.findByTestId('website-closures-list')).getAllByTestId(
        'website-closure-edit',
      )[1]!,
    );
    fireEvent.click(within(await screen.findByRole('dialog')).getByTestId('closure-save'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false);
  });

  it.each([
    ['date_in_past', 422, 'This date has already passed.', undefined],
    ['closure_overlap', 409, 'These dates overlap another closure of this branch.', undefined],
    ['range_too_long', 422, 'The range is too long — at most 366 days.', { max_days: 366 }],
  ])(
    'Scenario: %s — the alert at the top of the dialog, the input kept',
    async (code, status, text, context) => {
      openClosures({
        'POST /api/v1/website/closures': json(status, {
          ...problem(status, code),
          ...(context ? { context } : {}),
        }),
      });
      fireEvent.click(await screen.findByTestId('website-closure-add'));
      const dialog = await screen.findByRole('dialog');
      typeDate('Start date', '01/10/2026');
      typeDate('End date', '02/10/2026');
      fireEvent.change(within(dialog).getByTestId('closure-notice-mm'), {
        target: { value: 'ပိတ်' },
      });
      fireEvent.click(within(dialog).getByTestId('closure-save'));
      expect((await within(dialog).findByTestId('closure-alert')).textContent).toContain(text);
      expect((within(dialog).getByTestId('closure-notice-mm') as HTMLInputElement).value).toBe(
        'ပိတ်',
      );
    },
  );

  it('Scenario: the end before the start — the message under the end date, nothing sent', async () => {
    openClosures();
    fireEvent.click(await screen.findByTestId('website-closure-add'));
    const dialog = await screen.findByRole('dialog');
    typeDate('Start date', '13/10/2026');
    typeDate('End date', '12/10/2026');
    fireEvent.change(within(dialog).getByTestId('closure-notice-mm'), {
      target: { value: 'ပိတ်' },
    });
    fireEvent.click(within(dialog).getByTestId('closure-save'));
    expect(
      await within(screen.getByTestId('closure-field-end_date')).findByText(
        'The end must be after the start.',
      ),
    ).toBeTruthy();
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });

  it('a stale edit keeps the input and offers Reload', async () => {
    openClosures({
      [`PATCH /api/v1/website/closures/${CLOSURES.upcoming.id}`]: json(
        409,
        problem(409, 'conflict'),
      ),
    });
    fireEvent.click(
      within(await screen.findByTestId('website-closures-list')).getAllByTestId(
        'website-closure-edit',
      )[1]!,
    );
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByTestId('closure-notice-mm'), {
      target: { value: 'ပြင်' },
    });
    fireEvent.click(within(dialog).getByTestId('closure-save'));
    const banner = await within(dialog).findByTestId('closure-conflict');
    expect(within(banner).getByRole('button', { name: 'Reload' })).toBeTruthy();
    expect((within(dialog).getByTestId('closure-notice-mm') as HTMLInputElement).value).toBe(
      'ပြင်',
    );
  });
});

describe('End today and Delete', () => {
  it('Scenario: End today — the confirm step, end_date = today, and the closure shows 04/Oct – 05/Oct without Delete', async () => {
    const success = vi.spyOn(toast, 'success').mockImplementation(() => undefined);
    const ended = {
      ...CLOSURES.current,
      end_date: '2026-10-05',
      updated_at: '2026-10-05T10:50:00.000+06:30',
    };
    let patched = false;
    openClosures({
      [`GET ${LIST}`]: () =>
        page(patched ? [ended, CLOSURES.upcoming] : [CLOSURES.current, CLOSURES.upcoming]),
      [`PATCH /api/v1/website/closures/${CLOSURES.current.id}`]: () => {
        patched = true;
        return json(200, { closure: ended, affected_bookings: [], warnings: [] });
      },
    });
    await screen.findByTestId('website-closures-list');
    fireEvent.click(within(rowOf(CLOSURES.current)).getByTestId('website-closure-end'));
    const confirm = await screen.findByRole('alertdialog');
    expect(within(confirm).getByText('End this closure today?')).toBeTruthy();
    fireEvent.click(within(confirm).getByRole('button', { name: 'End today' }));
    await waitFor(() => expect(success).toHaveBeenCalled());
    expect(sent('PATCH').body).toStrictEqual({
      end_date: '2026-10-05',
      expected_updated_at: CLOSURES.current.updated_at,
    });
    await waitFor(() =>
      expect(within(rowOf(CLOSURES.current)).getByTestId('website-closure-dates').textContent).toBe(
        '04/Oct/2026 – 05/Oct/2026',
      ),
    );
    expect(within(rowOf(CLOSURES.current)).queryByTestId('website-closure-delete')).toBeNull();
    expect(screen.queryByTestId('website-affected')).toBeNull();
  });

  it('going back from the confirm step sends nothing', async () => {
    openClosures();
    await screen.findByTestId('website-closures-list');
    fireEvent.click(within(rowOf(CLOSURES.current)).getByTestId('website-closure-end'));
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Go back' }),
    );
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false);
  });

  it('Scenario: Delete an upcoming closure — the confirm step, then the archive call and the list without it', async () => {
    const success = vi.spyOn(toast, 'success').mockImplementation(() => undefined);
    let archived = false;
    openClosures({
      [`GET ${LIST}`]: () =>
        page(archived ? [CLOSURES.current] : [CLOSURES.current, CLOSURES.upcoming]),
      [`POST /api/v1/website/closures/${CLOSURES.upcoming.id}/archive`]: () => {
        archived = true;
        return json(200, {
          ...CLOSURES.upcoming,
          state: 'archived',
          archived_at: '2026-10-05T10:55:00.000+06:30',
        });
      },
    });
    await screen.findByTestId('website-closures-list');
    fireEvent.click(within(rowOf(CLOSURES.upcoming)).getByTestId('website-closure-delete'));
    const confirm = await screen.findByRole('alertdialog');
    expect(within(confirm).getByText('Delete this closure?')).toBeTruthy();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(success).toHaveBeenCalled());
    expect(sent('POST').body).toStrictEqual({});
    await waitFor(() =>
      expect(screen.queryByTestId(`website-closure-row-${CLOSURES.upcoming.id}`)).toBeNull(),
    );
  });

  it('a refused delete (422 closure_started) is the alert above the list, and no toast', async () => {
    const success = vi.spyOn(toast, 'success').mockImplementation(() => undefined);
    openClosures({
      [`POST /api/v1/website/closures/${CLOSURES.upcoming.id}/archive`]: json(
        422,
        problem(422, 'closure_started'),
      ),
    });
    await screen.findByTestId('website-closures-list');
    fireEvent.click(within(rowOf(CLOSURES.upcoming)).getByTestId('website-closure-delete'));
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }),
    );
    expect((await screen.findByTestId('website-closures-alert')).textContent).toContain(
      'This closure has already started',
    );
    expect(success).not.toHaveBeenCalled();
  });
});
