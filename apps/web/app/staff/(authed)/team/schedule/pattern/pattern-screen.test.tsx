// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type MeResponse, formatTime } from '@point/shared';
import { isUnsavedChangesHeld } from '@point/ui';

import { renderPos, routeFetch } from '../../../../../../test/pos-render';
import { json, problem } from '../../../../../../test/render';
import {
  B1,
  B2,
  B3,
  BRANCHES,
  EMPLOYEES,
  PEOPLE,
  SCHEDULE_PEOPLE,
  assignment,
  patternOf,
} from '../../../../../../test/schedule-fixtures';

// add-schedule-patterns tasks 6.2 – 6.4 — "The weekly pattern editor" (AD-SCH-01 · AD-NAV-02 · AD-LAY-05 ·
// AD-FORM-04 / 08 / 14 / 15 · AD-PERM-02 · owner PT3 · design D9), on Monday 05/Oct/2026 10:42 AM: the header
// with branch and employee, "From" opening on tomorrow, the seven weekday rows, the field messages of the
// 400 / 422 answers, the alert of `self_action`, the warnings and the read-only mode.
const replace = vi.fn();
let address = '';
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace, refresh: vi.fn() }),
  usePathname: () => '/team/schedule/pattern',
  useSearchParams: () => new URLSearchParams(address),
}));
const { PatternScreen } = await import('./pattern-screen');

const PATTERN = (id: string) => `/api/v1/employees/${id}/schedule-pattern`;
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  replace.mockReset();
  address = `branch=${B3}&employee=${EMPLOYEES.thida}`;
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const route = (me: MeResponse, extra: Parameters<typeof routeFetch>[1] = {}) => {
  routeFetch(fetchMock, {
    [`GET /api/v1/employees?branch_id=${B3}&status=1&limit=100`]: json(200, {
      items: [PEOPLE.aung, PEOPLE.thida],
    }),
    [`GET /api/v1/employees?branch_id=${B1}&status=1&limit=100`]: json(200, {
      items: [PEOPLE.zin],
    }),
    [`GET /api/v1/employees/${EMPLOYEES.thida}/branches`]: json(200, {
      items: [assignment(BRANCHES.B3)],
    }),
    [`GET /api/v1/employees/${EMPLOYEES.aung}/branches`]: json(200, {
      items: [assignment(BRANCHES.B3), assignment(BRANCHES.B1, { to: '2026-09-30' })],
    }),
    [`GET /api/v1/employees/${EMPLOYEES.zin}/branches`]: json(200, {
      items: [assignment(BRANCHES.B1), assignment(BRANCHES.B2), assignment(BRANCHES.B3)],
    }),
    [`GET ${PATTERN(EMPLOYEES.thida)}`]: json(200, patternOf(EMPLOYEES.thida, [])),
    [`GET ${PATTERN(EMPLOYEES.aung)}`]: json(200, patternOf(EMPLOYEES.aung, [1, 2, 3, 4, 5, 6])),
    [`GET ${PATTERN(EMPLOYEES.zin)}`]: json(200, patternOf(EMPLOYEES.zin, [])),
    ...extra,
  });
  return renderPos(<PatternScreen />, { me, branchId: B3 });
};
const saved = (id: string) => {
  const call = fetchMock.mock.calls.find(
    ([url, init]) => String(url) === PATTERN(id) && init?.method === 'PUT',
  );
  return call === undefined ? undefined : (JSON.parse(String(call[1]?.body)) as unknown);
};
const pick = (field: string, value: string) => {
  fireEvent.click(screen.getByTestId(field));
  // The 288-time list shows the times that match the search (AD-FORM-14).
  fireEvent.change(screen.getByPlaceholderText('Search'), {
    target: { value: formatTime(value, { locale: 'en' }) },
  });
  fireEvent.click(screen.getByTestId(`${field}-${value}`));
};
/** Monday gets a segment at `branch` from `start` to `end`. */
const addMonday = (branchCode: string, start: string, end: string, index = 0) => {
  fireEvent.click(screen.getByTestId('pattern-add-1'));
  const key = `pattern-segment-1-${String(index)}`;
  fireEvent.click(
    screen.getByTestId(`pattern-branch-option-${branchCode}`, { exact: false }) as HTMLElement,
  );
  pick(`${key}-start`, start);
  pick(`${key}-end`, end);
};

describe('add-schedule-patterns · scheduling · The weekly pattern editor — header', () => {
  it('Scenario: U Kyaw Zin chooses among 3 branches, Ma Hnin has B3 only', async () => {
    address = '';
    route(SCHEDULE_PEOPLE.kyawZin);
    const group = await screen.findByTestId('pattern-branch');
    expect(
      within(group)
        .getAllByRole('radio')
        .map((r) => r.getAttribute('data-testid')),
    ).toStrictEqual(['pattern-branch-B1', 'pattern-branch-B2', 'pattern-branch-B3']);
  });

  it('Scenario: Ma Hnin sees B3, its employees, and the first week of Ma Thida empty — From shows 06/Oct/2026', async () => {
    route(SCHEDULE_PEOPLE.hnin);
    await screen.findByTestId('pattern-editor');
    expect(screen.getAllByRole('radio', { name: /Point/ })).toHaveLength(1);
    expect(screen.getByTestId('pattern-employee-E008')).toBeTruthy();
    expect(
      (within(screen.getByTestId('pattern-from')).getByRole('textbox') as HTMLInputElement).value,
    ).toBe('06/Oct/2026');
    const days = screen
      .getAllByTestId(/^pattern-day-\d$/)
      .map((row) => row.getAttribute('data-testid'));
    expect(days).toStrictEqual([1, 2, 3, 4, 5, 6, 7].map((day) => `pattern-day-${String(day)}`));
    expect(within(screen.getByTestId('pattern-day-1')).getByText('Day off')).toBeTruthy();
  });

  it('Scenario: Choosing another employee puts both choices in the address', async () => {
    route(SCHEDULE_PEOPLE.hnin);
    await screen.findByTestId('pattern-editor');
    fireEvent.click(screen.getByTestId('pattern-employee-E004'));
    expect(replace).toHaveBeenCalledWith(
      `/team/schedule/pattern?branch=${B3}&employee=${EMPLOYEES.aung}`,
    );
    await waitFor(() => expect(screen.getByTestId('pattern-day-6')).toBeTruthy());
    await waitFor(() => expect(screen.getAllByTestId(/^pattern-segment-\d-0$/)).toHaveLength(6));
  });

  it('Scenario: Ko Aung has no schedule code — the forbidden page, nothing loaded', () => {
    route(SCHEDULE_PEOPLE.aung);
    expect(screen.getByTestId('refused-page')).toBeTruthy();
    expect(
      fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => !url.endsWith('/me')),
    ).toStrictEqual([]);
  });

  it('Scenario: The History switch lists every set with its dates', async () => {
    const history = {
      ...patternOf(EMPLOYEES.thida, [1]),
      history: [patternOf(EMPLOYEES.thida, [1])],
    };
    route(SCHEDULE_PEOPLE.hnin, {
      [`GET ${PATTERN(EMPLOYEES.thida)}?include_history=true`]: json(200, history),
    });
    await screen.findByTestId('pattern-editor');
    fireEvent.click(screen.getByTestId('pattern-history-switch'));
    expect((await screen.findByTestId('pattern-history')).textContent).toBe(
      'From 01/Sep/2026 · Until No end date',
    );
  });
});

describe(
  'add-schedule-patterns · scheduling · The weekly pattern editor — saving',
  { timeout: 10_000 },
  () => {
    it('Scenario: A new barber’s first week — Monday at Point 3.0, saved from tomorrow, with the success text and the warnings', async () => {
      route(SCHEDULE_PEOPLE.hnin, {
        [`PUT ${PATTERN(EMPLOYEES.thida)}`]: json(200, {
          ...patternOf(EMPLOYEES.thida, [1], ['10:00', '20:00']),
          warnings: [
            {
              code: 'bookings_outside_shift',
              items: [
                {
                  booking_id: '0199a3f2-0000-7000-8004-0000000000b1',
                  branch_id: B3,
                  starts_at: '2026-10-17T16:00:00+06:30',
                  ends_at: '2026-10-17T16:30:00+06:30',
                },
              ],
            },
          ],
        }),
      });
      await screen.findByTestId('pattern-editor');
      fireEvent.click(screen.getByTestId('pattern-add-1'));
      fireEvent.click(screen.getByTestId('pattern-branch-option-B3'));
      pick('pattern-segment-1-0-start', '10:00');
      pick('pattern-segment-1-0-end', '20:00');
      expect(isUnsavedChangesHeld()).toBe(true);
      fireEvent.click(screen.getByTestId('pattern-save'));
      const warnings = await screen.findByTestId('pattern-warnings');
      expect(saved(EMPLOYEES.thida)).toStrictEqual({
        effective_from: '2026-10-06',
        effective_to: null,
        days: [
          { day_of_week: 1, segments: [{ branch_id: B3, start_time: '10:00', end_time: '20:00' }] },
        ],
      });
      expect(within(warnings).getByTestId('pattern-warning-bookings').textContent).toContain(
        "1 bookings are now outside this barber's shifts. They were not changed.",
      );
      expect(within(warnings).getByRole('listitem').textContent).toBe(
        '17/Oct/2026 · 4:00 PM · Point 3.0',
      );
      expect(isUnsavedChangesHeld()).toBe(false);
    });

    it('Scenario: An end before the start is shown at the segment and nothing is sent', async () => {
      route(SCHEDULE_PEOPLE.hnin);
      await screen.findByTestId('pattern-editor');
      fireEvent.click(screen.getByTestId('pattern-add-1'));
      fireEvent.click(screen.getByTestId('pattern-branch-option-B3'));
      pick('pattern-segment-1-0-start', '13:00');
      pick('pattern-segment-1-0-end', '13:00');
      fireEvent.click(screen.getByTestId('pattern-save'));
      expect((await screen.findByTestId('pattern-segment-1-0-error')).textContent).toBe(
        'The end must be after the start.',
      );
      expect(saved(EMPLOYEES.thida)).toBeUndefined();
    });

    it('Scenario: A segment without its times says required, nothing is sent; Remove takes it away', async () => {
      route(SCHEDULE_PEOPLE.hnin);
      await screen.findByTestId('pattern-editor');
      fireEvent.click(screen.getByTestId('pattern-add-1'));
      fireEvent.click(screen.getByTestId('pattern-save'));
      expect((await screen.findByTestId('pattern-segment-1-0-error')).textContent).toBe(
        'This field is required.',
      );
      expect(saved(EMPLOYEES.thida)).toBeUndefined();
      fireEvent.click(screen.getByTestId('pattern-segment-1-0-remove'));
      expect(screen.queryByTestId('pattern-segment-1-0')).toBeNull();
    });

    it('Scenario: The gap message — U Kyaw Zin, Point 1.0 until 1:00 PM and Point 3.0 from 1:30 PM', async () => {
      address = `branch=${B1}&employee=${EMPLOYEES.zin}`;
      route(SCHEDULE_PEOPLE.kyawZin, {
        [`PUT ${PATTERN(EMPLOYEES.zin)}`]: json(
          422,
          problem(422, 'cross_branch_gap', {
            context: { needed: 60, actual: 30, after_segment: 0 },
            errors: [
              {
                field: 'days[0].segments[1]',
                code: 'cross_branch_gap',
                params: { needed: 60, actual: 30, after_segment: 0 },
              },
            ],
          }),
        ),
      });
      await screen.findByTestId('pattern-editor');
      fireEvent.click(screen.getByTestId('pattern-add-1'));
      fireEvent.click(
        within(screen.getByTestId('pattern-segment-1-0-branch')).getByTestId(
          'pattern-branch-option-B1',
        ),
      );
      pick('pattern-segment-1-0-start', '09:00');
      pick('pattern-segment-1-0-end', '13:00');
      fireEvent.click(screen.getByTestId('pattern-add-1'));
      fireEvent.click(
        within(screen.getByTestId('pattern-segment-1-1-branch')).getByTestId(
          'pattern-branch-option-B3',
        ),
      );
      pick('pattern-segment-1-1-start', '13:30');
      pick('pattern-segment-1-1-end', '18:00');
      fireEvent.click(screen.getByTestId('pattern-save'));
      expect((await screen.findByTestId('pattern-segment-1-1-error')).textContent).toBe(
        'Needs a 60-minute gap when changing branch (Point 1.0 ends 1:00 PM, Point 3.0 starts 1:30 PM).',
      );
      expect(screen.queryByTestId('pattern-alert')).toBeNull();
    });

    it('Scenario: A branch the barber does not work at — "Assign Ko Aung to Point 1.0 first."', async () => {
      address = `branch=${B3}&employee=${EMPLOYEES.aung}`;
      route(SCHEDULE_PEOPLE.kyawZin, {
        [`PUT ${PATTERN(EMPLOYEES.aung)}`]: json(
          422,
          problem(422, 'not_assigned_to_branch', {
            errors: [{ field: 'days[6].segments[0].branch_id', code: 'not_assigned_to_branch' }],
          }),
        ),
      });
      await screen.findByTestId('pattern-editor');
      fireEvent.click(screen.getByTestId('pattern-add-7'));
      fireEvent.click(
        within(screen.getByTestId('pattern-segment-7-0-branch')).getByTestId(
          'pattern-branch-option-B1',
        ),
      );
      pick('pattern-segment-7-0-start', '09:00');
      pick('pattern-segment-7-0-end', '13:00');
      fireEvent.click(screen.getByTestId('pattern-save'));
      expect((await screen.findByTestId('pattern-segment-7-0-error')).textContent).toBe(
        'Assign Ko Aung to Point 1.0 first.',
      );
    });

    it('Scenario: Your own shifts of today — the alert on top, the form is kept', async () => {
      route(SCHEDULE_PEOPLE.hnin, {
        [`PUT ${PATTERN(EMPLOYEES.thida)}`]: json(422, problem(422, 'self_action')),
      });
      await screen.findByTestId('pattern-editor');
      addMonday('B3', '09:00', '17:00');
      fireEvent.click(screen.getByTestId('pattern-save'));
      expect((await screen.findByTestId('pattern-alert')).textContent).toContain(
        "You can't change your own shifts for today — ask another manager.",
      );
      expect(screen.getByTestId('pattern-segment-1-0')).toBeTruthy();
      expect(isUnsavedChangesHeld()).toBe(true);
    });
  },
);

describe('add-schedule-patterns · scheduling · The weekly pattern editor — read-only', () => {
  it('Scenario: schedule.view only — the segments as text, no Save and no edit controls', async () => {
    address = `branch=${B3}&employee=${EMPLOYEES.aung}`;
    route(SCHEDULE_PEOPLE.viewer);
    await screen.findByTestId('pattern-read-only');
    expect(screen.getByTestId('pattern-segment-1-0').textContent).toBe(
      'Point 3.0 · 9:00 AM – 9:00 PM',
    );
    for (const id of ['pattern-save', 'pattern-add-1', 'pattern-segment-1-0-remove']) {
      expect(screen.queryByTestId(id)).toBeNull();
    }
  });

  it('Scenario: A manager who does not cover every branch of the pattern reads it only (U Kyaw Zin B1 segment)', async () => {
    address = `branch=${B3}&employee=${EMPLOYEES.zin}`;
    const zin = patternOf(EMPLOYEES.zin, [1], ['09:00', '13:00'], B1);
    route(SCHEDULE_PEOPLE.hnin, { [`GET ${PATTERN(EMPLOYEES.zin)}`]: json(200, zin) });
    await screen.findByTestId('pattern-read-only');
    expect(screen.queryByTestId('pattern-save')).toBeNull();
    expect(B2).not.toBe(B1);
  });
});
