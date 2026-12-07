// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type MeResponse, formatTime } from '@point/shared';

import { EMPLOYEE_IDS, employeeOf } from '../../test/employee-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import {
  B3,
  BRANCHES,
  EMPLOYEES,
  SCHEDULE_PEOPLE,
  assignment,
  patternOf,
} from '../../test/schedule-fixtures';

// add-schedule-patterns task 7.1 (part B3) — the Schedule tab of the employee page (AD-EMP-02 · AD-SCH-01 ·
// AD-PERM-02 · design D9), on Monday 05/Oct/2026 10:42 AM: the weekly pattern editor fixed to the employee of the
// page — Ko Aung's six days, "From" opening on tomorrow, the History switch, a save, the read-only mode and the
// error state of a refused read. There is no branch or employee choice: the page already chose the employee.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => `/employees/${EMPLOYEES.aung}`,
  useSearchParams: () => new URLSearchParams('tab=schedule'),
}));
const { EmployeeScheduleTab } = await import('./EmployeeScheduleTab');

const AUNG = employeeOf({ id: EMPLOYEE_IDS.E004 });
const PATTERN = `/api/v1/employees/${EMPLOYEES.aung}/schedule-pattern`;
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const route = (me: MeResponse, extra: Parameters<typeof routeFetch>[1] = {}) => {
  routeFetch(fetchMock, {
    [`GET ${PATTERN}`]: json(200, patternOf(EMPLOYEES.aung, [1, 2, 3, 4, 5, 6])),
    [`GET /api/v1/employees/${EMPLOYEES.aung}/branches`]: json(200, {
      items: [assignment(BRANCHES.B3)],
    }),
    ...extra,
  });
  return renderPos(<EmployeeScheduleTab employee={AUNG} />, { me, branchId: B3 });
};
const requests = () =>
  fetchMock.mock.calls
    .map(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}`)
    .filter((request) => !request.endsWith('/api/v1/me'));
const saved = () => {
  const call = fetchMock.mock.calls.find(
    ([url, init]) => String(url) === PATTERN && init?.method === 'PUT',
  );
  return call === undefined ? undefined : (JSON.parse(String(call[1]?.body)) as unknown);
};
const pick = (field: string, value: string) => {
  fireEvent.click(screen.getByTestId(field));
  fireEvent.change(screen.getByPlaceholderText('Search'), {
    target: { value: formatTime(value, { locale: 'en' }) },
  });
  fireEvent.click(screen.getByTestId(`${field}-${value}`));
};

describe('add-schedule-patterns · scheduling · The Schedule tab of the employee page — the editor', () => {
  it('Scenario: Ma Hnin opens Ko Aung — his six days, "From" on tomorrow, no branch or employee choice', async () => {
    route(SCHEDULE_PEOPLE.hnin);
    await screen.findByTestId('pattern-editor');
    expect(screen.getAllByTestId(/^pattern-segment-\d-0$/)).toHaveLength(6);
    expect(within(screen.getByTestId('pattern-day-7')).getByText('Day off')).toBeTruthy();
    expect(
      (within(screen.getByTestId('pattern-from')).getByRole('textbox') as HTMLInputElement).value,
    ).toBe('06/Oct/2026');
    expect(screen.queryByTestId('pattern-branch')).toBeNull();
    expect(screen.queryByTestId('pattern-employee')).toBeNull();
    // Only the pattern and the assignments of this employee are read — no list of employees, no roster.
    expect(requests().sort()).toStrictEqual(
      [`GET ${PATTERN}`, `GET /api/v1/employees/${EMPLOYEES.aung}/branches`].sort(),
    );
  });

  it('Scenario: A change is saved for Ko Aung from tomorrow, with the success text', async () => {
    route(SCHEDULE_PEOPLE.hnin, {
      [`PUT ${PATTERN}`]: json(200, {
        ...patternOf(EMPLOYEES.aung, [1, 2, 3, 4, 5, 6], ['09:00', '20:00']),
        warnings: [],
      }),
    });
    await screen.findByTestId('pattern-editor');
    pick('pattern-segment-1-0-end', '20:00');
    fireEvent.click(screen.getByTestId('pattern-save'));
    await waitFor(() => expect(saved()).toBeDefined());
    expect(saved()).toMatchObject({
      effective_from: '2026-10-06',
      effective_to: null,
      days: expect.arrayContaining([
        {
          day_of_week: 1,
          segments: [{ branch_id: B3, start_time: '09:00', end_time: '20:00' }],
        },
      ]) as unknown,
    });
  });

  it('Scenario: The History switch lists every set with its dates', async () => {
    const history = {
      ...patternOf(EMPLOYEES.aung, [1]),
      history: [patternOf(EMPLOYEES.aung, [1])],
    };
    route(SCHEDULE_PEOPLE.hnin, { [`GET ${PATTERN}?include_history=true`]: json(200, history) });
    await screen.findByTestId('pattern-editor');
    fireEvent.click(screen.getByTestId('pattern-history-switch'));
    expect((await screen.findByTestId('pattern-history')).textContent).toBe(
      'From 01/Sep/2026 · Until No end date',
    );
  });
});

describe('add-schedule-patterns · scheduling · The Schedule tab of the employee page — read-only and refusals', () => {
  it('Scenario: schedule.view only — the segments as text, no Save and no edit controls', async () => {
    route(SCHEDULE_PEOPLE.viewer);
    await screen.findByTestId('pattern-read-only');
    expect(screen.getByTestId('pattern-segment-1-0').textContent).toBe(
      'Point 3.0 · 9:00 AM – 9:00 PM',
    );
    for (const id of ['pattern-save', 'pattern-add-1', 'pattern-segment-1-0-remove']) {
      expect(screen.queryByTestId(id)).toBeNull();
    }
  });

  it('Scenario: The API refuses the read (403) — the error state with Retry, no editor', async () => {
    route(SCHEDULE_PEOPLE.hnin, {
      [`GET ${PATTERN}`]: json(403, problem(403, 'forbidden')),
    });
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.queryByTestId('pattern-editor')).toBeNull();
    expect(screen.queryByTestId('pattern-save')).toBeNull();
  });
});
