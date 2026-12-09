// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { EligibilityMatrix, EligibilitySetRequest, MeResponse } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { toast } from '@point/ui';

import {
  ELIGIBILITY_MATRIX_B3,
  ELIGIBILITY_PEOPLE,
} from '../../../../../test/eligibility-fixtures';
import { renderPos, routeFetch, type Route } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';

// add-service-eligibility tasks 4.1 – 4.5 — services-pricing "Settings › Eligibility shows one branch's
// matrix from a date" and "The matrix is edited and saved as one bulk set" (AD-SVC-03 · AD-CMP-04 ·
// AD-NAV-04 · AD-PERM-02 / 04 · AD-FORM-04 / 08 · AD-STATE-01 … 04 · AD-TOAST-01 · owner EL3 · design D6),
// on B3 at 11:00 AM Monday 05/Oct/2026 (the render clock reads 10:42 AM): Ko Aung and Ko Min ticked for
// the three services from 01/Sep/2026, Ma Thida (INVITED) not ticked.
const push = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
const search = vi.hoisted(() => ({ current: new URLSearchParams() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace, refresh: vi.fn() }),
  usePathname: () => '/settings/eligibility',
  useSearchParams: () => search.current,
}));
const { EligibilityScreen } = await import('./eligibility-screen');

const { branches, employees, services } = FIXTURE_IDS;
const matrixUrl = (branch: string, asOf: string) =>
  `GET /api/v1/branches/${branch}/eligibilities?as_of=${asOf}`;
const SET = `POST /api/v1/branches/${branches.B3}/eligibilities/set`;
const TODAY = matrixUrl(branches.B3, '2026-10-05');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  push.mockReset();
  replace.mockReset();
  search.current = new URLSearchParams();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const flush = () => act(async () => {});
const show = (
  me: MeResponse,
  routes: Record<string, Route> = { [TODAY]: json(200, ELIGIBILITY_MATRIX_B3) },
) => {
  routeFetch(fetchMock, routes);
  return renderPos(<EligibilityScreen />, { me });
};
const eligible = (employee: string, service: string) =>
  screen.getByTestId(`eligible-${employee}-${service}`);
const home = (employee: string, service: string) =>
  screen.getByTestId(`home-${employee}-${service}`);
const ticked = (element: HTMLElement) => element.getAttribute('data-state') === 'checked';
/** The matrix reads made so far (the screen's `/me` observer may load `/me` again — not counted). */
const matrixReads = () =>
  fetchMock.mock.calls.filter(([url]) => String(url).includes('/eligibilities?as_of='));
const sent = (): EligibilitySetRequest[] =>
  fetchMock.mock.calls
    .filter(([url, init]) => String(url).endsWith('/eligibilities/set') && init?.method === 'POST')
    .map(([, init]) => JSON.parse(String(init?.body)) as EligibilitySetRequest);

/** The B3 matrix after Ma Thida's two ticks: 8 cells (Scenario: Ma Hnin sets up Ma Thida). */
function withThida(): EligibilityMatrix {
  const cell = (service: string, homeAllowed: boolean) => ({
    employee_id: employees.E008,
    branch_id: branches.B3,
    service_id: service,
    home_allowed: homeAllowed,
    effective_from: '2026-10-05',
    effective_to: null,
  });
  return {
    ...ELIGIBILITY_MATRIX_B3,
    cells: [
      ...ELIGIBILITY_MATRIX_B3.cells,
      cell(services.HAIRCUT, true),
      cell(services.SHAVE, false),
    ],
  };
}

describe('Scenario: Ma Hnin opens the screen (AD-SVC-03 · AD-NAV-04 · owner EL3)', () => {
  it('shows Point 3.0, From 05/Oct/2026, a 5 × 3 grid with 6 ticked cells "from 01/Sep/2026" and no Home', async () => {
    show(ELIGIBILITY_PEOPLE.hnin);
    expect(await screen.findByTestId(`cell-${employees.E004}-${services.HAIRCUT}`)).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Point 3.0' })).toBeTruthy();
    expect(screen.getAllByRole('radio')).toHaveLength(1);
    expect((screen.getByRole('textbox', { name: /From/ }) as HTMLInputElement).value).toBe(
      '05/Oct/2026',
    );
    expect(screen.getAllByRole('rowheader')).toHaveLength(5);
    expect(screen.getAllByRole('columnheader')).toHaveLength(4); // Employee + 3 services
    const boxes = screen
      .getAllByRole('checkbox')
      .filter((box) => box.getAttribute('data-testid')?.startsWith('eligible-'));
    expect(boxes).toHaveLength(15);
    expect(boxes.filter(ticked)).toHaveLength(6);
    expect(screen.getAllByText('from 01/Sep/2026')).toHaveLength(6);
    expect(
      screen
        .getAllByRole('checkbox')
        .filter((box) => box.getAttribute('data-testid')?.startsWith('home-'))
        .filter(ticked),
    ).toHaveLength(0);
    expect(matrixReads()).toHaveLength(1);
  });

  it('Scenario: The admin chooses a branch — Point 1.0, Point 2.0 and Point 3.0', async () => {
    show(ELIGIBILITY_PEOPLE.kyawZin, {
      [matrixUrl(branches.B3, '2026-10-05')]: json(200, ELIGIBILITY_MATRIX_B3),
    });
    await flush();
    expect(
      screen
        .getAllByRole('radio')
        .map((radio) => radio.getAttribute('aria-label') ?? radio.parentElement?.textContent),
    ).toBeDefined();
    for (const name of ['Point 1.0', 'Point 2.0', 'Point 3.0']) {
      expect(screen.getByRole('radio', { name })).toBeTruthy();
    }
  });

  it('opens the branch and date of the address', async () => {
    search.current = new URLSearchParams({ branch: branches.B1, from: '2026-10-12' });
    show(ELIGIBILITY_PEOPLE.kyawZin, {
      [matrixUrl(branches.B1, '2026-10-12')]: json(200, {
        ...ELIGIBILITY_MATRIX_B3,
        branch_id: branches.B1,
        as_of: '2026-10-12',
        employees: [],
        cells: [],
      }),
    });
    expect(await screen.findByText('No one is assigned to this branch on this date.')).toBeTruthy();
    expect((screen.getByRole('textbox', { name: /From/ }) as HTMLInputElement).value).toBe(
      '12/Oct/2026',
    );
  });

  it('Scenario: A barber has no entry — the address shows the 403 page, nothing loaded', async () => {
    show(ELIGIBILITY_PEOPLE.aung);
    expect(await screen.findByTestId('refused-page')).toBeTruthy();
    expect(matrixReads()).toHaveLength(0);
  });

  it('Scenario: No employee on the date — the empty state of eligibility.empty.noEmployees', async () => {
    show(ELIGIBILITY_PEOPLE.hnin, {
      [TODAY]: json(200, { ...ELIGIBILITY_MATRIX_B3, employees: [], cells: [] }),
    });
    expect(await screen.findByText('No one is assigned to this branch on this date.')).toBeTruthy();
  });

  it('shows the no-services empty state when the branch sells nothing', async () => {
    show(ELIGIBILITY_PEOPLE.hnin, {
      [TODAY]: json(200, { ...ELIGIBILITY_MATRIX_B3, services: [], cells: [] }),
    });
    expect(await screen.findByText('No service is sold at this branch.')).toBeTruthy();
  });

  it('Scenario: The read fails — the error state with Retry and the error ID 0199a3f2', async () => {
    show(ELIGIBILITY_PEOPLE.hnin, { [TODAY]: json(500, problem(500, 'internal_error')) });
    expect(await screen.findByText('Error ID: 0199a3f2')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('Scenario: Ma Hnin sets up Ma Thida (AD-CMP-04 · AD-TOAST-01 · P2.ELG.02)', () => {
  it('ticks Haircut with Home and Shave, saves one request with two items, toasts, shows 8 cells', async () => {
    const success = vi.spyOn(toast, 'success');
    show(ELIGIBILITY_PEOPLE.hnin, {
      [TODAY]: json(200, ELIGIBILITY_MATRIX_B3),
      [SET]: json(200, { ...withThida(), warnings: [] }),
    });
    await screen.findByTestId(`cell-${employees.E008}-${services.HAIRCUT}`);
    expect(home(employees.E008, services.HAIRCUT).hasAttribute('disabled')).toBe(true);
    fireEvent.click(eligible(employees.E008, services.HAIRCUT));
    expect(home(employees.E008, services.HAIRCUT).hasAttribute('disabled')).toBe(false);
    fireEvent.click(home(employees.E008, services.HAIRCUT));
    fireEvent.click(eligible(employees.E008, services.SHAVE));
    fireEvent.click(screen.getByTestId('eligibility-save'));
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toStrictEqual({
      effective_from: '2026-10-05',
      items: [
        {
          employee_id: employees.E008,
          service_id: services.HAIRCUT,
          eligible: true,
          home_allowed: true,
        },
        {
          employee_id: employees.E008,
          service_id: services.SHAVE,
          eligible: true,
          home_allowed: false,
        },
      ],
    });
    await waitFor(() => expect(success).toHaveBeenCalledWith('Eligibility saved'));
    await waitFor(() =>
      expect(
        screen
          .getAllByRole('checkbox')
          .filter((box) => box.getAttribute('data-testid')?.startsWith('eligible-'))
          .filter(ticked),
      ).toHaveLength(8),
    );
    expect(ticked(home(employees.E008, services.HAIRCUT))).toBe(true);
    // The grid replaced by the answer: no further read of the matrix.
    expect(matrixReads()).toHaveLength(1);
  });

  it('Scenario: Eligibility lines name the barber and the service — Ko Min × Haircut un-ticked', async () => {
    const BOOKING = '0199a3f2-0000-7000-8e00-000000000007';
    show(ELIGIBILITY_PEOPLE.hnin, {
      [TODAY]: json(200, ELIGIBILITY_MATRIX_B3),
      [SET]: json(200, {
        ...ELIGIBILITY_MATRIX_B3,
        warnings: [
          {
            code: 'not_eligible_with_bookings',
            params: { count: 1 },
            items: [
              {
                booking_id: BOOKING,
                employee_id: employees.E005,
                branch_id: branches.B3,
                service_id: services.HAIRCUT,
                starts_at: '2026-10-07T14:00:00.000+06:30',
                ends_at: '2026-10-07T14:30:00.000+06:30',
              },
            ],
          },
        ],
      }),
    });
    await screen.findByTestId(`cell-${employees.E005}-${services.HAIRCUT}`);
    expect(screen.queryByTestId('booking-warnings')).toBeNull();
    fireEvent.click(eligible(employees.E005, services.HAIRCUT));
    fireEvent.click(screen.getByTestId('eligibility-save'));
    const alert = await screen.findByTestId('booking-warning-not_eligible_with_bookings');
    expect(alert.textContent).toContain(
      '1 booking is with a barber who no longer does this service here. They are kept — move or cancel them if needed.',
    );
    expect(within(alert).getByTestId('booking-warning-line').textContent).toBe(
      '07/Oct/2026 2:00 PM · Ko Min · Haircut · Open booking',
    );
    expect(within(alert).getByRole('link', { name: 'Open booking' }).getAttribute('href')).toBe(
      `/bookings/${BOOKING}`,
    );
  });

  it('clears Home when a cell is unticked and sends only eligible: false for it', async () => {
    show(ELIGIBILITY_PEOPLE.hnin, {
      [TODAY]: json(200, ELIGIBILITY_MATRIX_B3),
      [SET]: json(200, { ...ELIGIBILITY_MATRIX_B3, warnings: [] }),
    });
    await screen.findByTestId(`cell-${employees.E004}-${services.SHAVE}`);
    fireEvent.click(home(employees.E004, services.SHAVE));
    expect(ticked(home(employees.E004, services.SHAVE))).toBe(true);
    fireEvent.click(eligible(employees.E004, services.SHAVE));
    expect(ticked(home(employees.E004, services.SHAVE))).toBe(false);
    expect(home(employees.E004, services.SHAVE).hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByTestId('eligibility-save'));
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]?.items).toStrictEqual([
      { employee_id: employees.E004, service_id: services.SHAVE, eligible: false },
    ]);
  });

  it('Scenario: A whole column is three items — tick column ticks the unticked Hair wash boxes only', async () => {
    show(ELIGIBILITY_PEOPLE.hnin, {
      [TODAY]: json(200, ELIGIBILITY_MATRIX_B3),
      [SET]: json(200, { ...ELIGIBILITY_MATRIX_B3, warnings: [] }),
    });
    await screen.findByTestId(`tick-column-${services.HAIR_WASH}`);
    fireEvent.click(screen.getByTestId(`tick-column-${services.HAIR_WASH}`));
    fireEvent.click(screen.getByTestId('eligibility-save'));
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]?.items.map((item) => item.employee_id)).toStrictEqual([
      employees.E001,
      employees.E002,
      employees.E008,
    ]);
  });

  it('a whole row ticks every unticked box of the employee and keeps Home', async () => {
    show(ELIGIBILITY_PEOPLE.hnin);
    await screen.findByTestId(`tick-row-${employees.E008}`);
    fireEvent.click(screen.getByTestId(`tick-row-${employees.E008}`));
    for (const service of [services.HAIRCUT, services.SHAVE, services.HAIR_WASH]) {
      expect(ticked(eligible(employees.E008, service))).toBe(true);
      expect(ticked(home(employees.E008, service))).toBe(false);
    }
  });

  it('sends nothing when nothing changed', async () => {
    show(ELIGIBILITY_PEOPLE.hnin);
    await screen.findByTestId('eligibility-save');
    fireEvent.click(screen.getByTestId('eligibility-save'));
    await flush();
    expect(sent()).toStrictEqual([]);
  });
});

describe('Scenario: Saved after midnight (AD-FORM-04 · D-PLT-15)', () => {
  it('shows the text of error.effective_date_past in the alert at the top and keeps the ticks', async () => {
    show(ELIGIBILITY_PEOPLE.hnin, {
      [TODAY]: json(200, ELIGIBILITY_MATRIX_B3),
      [SET]: json(422, problem(422, 'effective_date_past')),
    });
    await screen.findByTestId(`cell-${employees.E008}-${services.HAIRCUT}`);
    fireEvent.click(eligible(employees.E008, services.HAIRCUT));
    fireEvent.click(screen.getByTestId('eligibility-save'));
    const alert = await screen.findByTestId('eligibility-alert');
    expect(within(alert).getByText("The start date can't be in the past.")).toBeTruthy();
    expect(ticked(eligible(employees.E008, services.HAIRCUT))).toBe(true);
    // The next change clears the alert.
    fireEvent.click(eligible(employees.E008, services.SHAVE));
    expect(screen.queryByTestId('eligibility-alert')).toBeNull();
  });

  it('shows another 422 (a barber who left the branch) the same way', async () => {
    show(ELIGIBILITY_PEOPLE.hnin, {
      [TODAY]: json(200, ELIGIBILITY_MATRIX_B3),
      [SET]: json(422, problem(422, 'not_assigned_to_branch')),
    });
    await screen.findByTestId(`cell-${employees.E008}-${services.HAIRCUT}`);
    fireEvent.click(eligible(employees.E008, services.HAIRCUT));
    fireEvent.click(screen.getByTestId('eligibility-save'));
    expect(
      await screen.findByText('This person is not assigned to this branch on this date.'),
    ).toBeTruthy();
  });
});

describe('Scenario: Leaving with unsaved ticks (AD-FORM-08)', () => {
  it('asks "Discard changes?" before changing From; Keep editing keeps the tick, Discard goes on', async () => {
    show(ELIGIBILITY_PEOPLE.hnin);
    await screen.findByTestId(`cell-${employees.E008}-${services.HAIRCUT}`);
    fireEvent.click(eligible(employees.E008, services.HAIRCUT));
    const input = screen.getByRole('textbox', { name: /From/ });
    fireEvent.change(input, { target: { value: '12/Oct/2026' } });
    fireEvent.blur(input);
    const dialog = await screen.findByRole('alertdialog', { name: 'Discard changes?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    expect(replace).not.toHaveBeenCalled();
    expect(ticked(eligible(employees.E008, services.HAIRCUT))).toBe(true);
    fireEvent.change(input, { target: { value: '13/Oct/2026' } });
    fireEvent.blur(input);
    fireEvent.click(
      within(await screen.findByRole('alertdialog', { name: 'Discard changes?' })).getByRole(
        'button',
        {
          name: 'Discard',
        },
      ),
    );
    // The guard has its own history entry while the page is dirty, so Discard replaces the address.
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith(
        `/settings/eligibility?branch=${branches.B3}&from=2026-10-13`,
      ),
    );
  });

  it('changes the date at once when nothing is ticked', async () => {
    show(ELIGIBILITY_PEOPLE.hnin);
    await screen.findByTestId(`cell-${employees.E008}-${services.HAIRCUT}`);
    const input = screen.getByRole('textbox', { name: /From/ });
    fireEvent.change(input, { target: { value: '12/Oct/2026' } });
    fireEvent.blur(input);
    expect(push).toHaveBeenCalledWith(
      `/settings/eligibility?branch=${branches.B3}&from=2026-10-12`,
    );
  });
});

describe('read-only modes (AD-PERM-02 · owner EL3)', () => {
  const noControls = () => {
    expect(screen.queryByTestId('eligibility-save')).toBeNull();
    expect(screen.queryByTestId(`tick-row-${employees.E004}`)).toBeNull();
    expect(screen.queryByTestId(`tick-column-${services.HAIRCUT}`)).toBeNull();
    for (const box of screen.getAllByRole('checkbox'))
      expect(box.hasAttribute('disabled')).toBe(true);
  };

  it('Scenario: A past date is read-only — 6 rows with Ko Naing, no Save, row or column control', async () => {
    search.current = new URLSearchParams({ branch: branches.B3, from: '2026-09-30' });
    const sixth = { employee_id: employees.E009, display_name: 'Ko Naing' };
    show(ELIGIBILITY_PEOPLE.hnin, {
      [matrixUrl(branches.B3, '2026-09-30')]: json(200, {
        ...ELIGIBILITY_MATRIX_B3,
        as_of: '2026-09-30',
        employees: [...ELIGIBILITY_MATRIX_B3.employees, sixth],
      }),
    });
    await screen.findByTestId(`cell-${employees.E009}-${services.HAIRCUT}`);
    expect(screen.getAllByRole('rowheader')).toHaveLength(6);
    expect(screen.getByText('This date has passed, so the table can only be viewed.')).toBeTruthy();
    noControls();
  });

  it('Scenario: The view code alone is read-only — ticks shown, no Save, row or column control', async () => {
    show(ELIGIBILITY_PEOPLE.viewer);
    await screen.findByTestId(`cell-${employees.E004}-${services.HAIRCUT}`);
    expect(ticked(eligible(employees.E004, services.HAIRCUT))).toBe(true);
    expect(screen.getByText('You can view this table but not change it.')).toBeTruthy();
    noControls();
  });
});
