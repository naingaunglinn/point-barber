// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { EligibilityRow, ServiceDto } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import { SUMMARIES } from '../../test/branch-fixtures';
import { EMPLOYEE_IDS, employeeOf } from '../../test/employee-fixtures';
import { ELIGIBILITY_PEOPLE } from '../../test/eligibility-fixtures';
import { HAIRCUT } from '../../test/price-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';

// add-service-eligibility tasks 5.1 / 6.4 — "The employee detail page has a Services tab" (AD-EMP-02 ·
// P2.ELG.03 · spec-fixtures 05/Oct/2026): Ma Hnin looks at Ko Aung (Point 3.0 with Haircut, Shave and Hair wash,
// each "from 01/Sep/2026", Home —), the History switch after a home change (Haircut twice), the empty, loading
// and error states.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/employees/x',
  useSearchParams: () => new URLSearchParams(),
}));

const { EmployeeServicesTab } = await import('./EmployeeServicesTab');

const { services, branches } = FIXTURE_IDS;
const KO_AUNG = employeeOf({ id: EMPLOYEE_IDS.E004, employee_code: 'E004', name_en: 'Ko Aung' });
const NAMES: Record<string, [string, string]> = {
  [services.HAIRCUT]: ['ဆံပင်ညှပ်', 'Haircut'],
  [services.SHAVE]: ['မုတ်ဆိတ်ရိတ်', 'Shave'],
  [services.HAIR_WASH]: ['ခေါင်းလျှော်', 'Hair wash'],
};
const detail = (id: string): ServiceDto => ({
  ...HAIRCUT,
  id,
  name_mm: NAMES[id]?.[0] ?? '',
  name_en: NAMES[id]?.[1] ?? null,
});
const row = (
  service: string,
  from: string,
  extra: Partial<EligibilityRow> = {},
): EligibilityRow => ({
  employee_id: EMPLOYEE_IDS.E004,
  branch_id: branches.B3,
  service_id: service,
  home_allowed: false,
  effective_from: from,
  effective_to: null,
  ...extra,
});
const TODAY = [
  row(services.HAIRCUT, '2026-09-01'),
  row(services.SHAVE, '2026-09-01'),
  row(services.HAIR_WASH, '2026-09-01'),
];

const ROWS = `GET /api/v1/employees/${EMPLOYEE_IDS.E004}/eligibilities`;
const HISTORY = `${ROWS}?include_history=true`;
const BRANCHES = 'GET /api/v1/branches';
const serviceRoutes = Object.fromEntries(
  [services.HAIRCUT, services.SHAVE, services.HAIR_WASH].map((id) => [
    `GET /api/v1/services/${id}`,
    json(200, detail(id)),
  ]),
);
const branchList = json(200, { items: [SUMMARIES.B1, SUMMARIES.B2, SUMMARIES.B3] });

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const requests = () =>
  fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}`);
const key = (service: string, from: string) => `${service}-${from}`;

describe('The Services tab — rows by branch (task 5.1)', () => {
  it('Scenario: Ma Hnin looks at Ko Aung — Point 3.0 with three services, each from 01/Sep/2026, Home —', async () => {
    routeFetch(fetchMock, {
      [ROWS]: json(200, { items: TODAY }),
      [BRANCHES]: branchList,
      ...serviceRoutes,
    });
    renderPos(<EmployeeServicesTab employee={KO_AUNG} />, { me: ELIGIBILITY_PEOPLE.hnin });
    const section = await screen.findByTestId(`employee-services-branch-${branches.B3}`);
    expect(within(section).getByRole('heading').textContent).toBe('Point 3.0');
    const items = within(section).getAllByRole('listitem');
    expect(items.map((item) => item.querySelector('.font-semibold')?.textContent)).toStrictEqual([
      'Haircut',
      'Shave',
      'Hair wash',
    ]);
    for (const service of [services.HAIRCUT, services.SHAVE, services.HAIR_WASH]) {
      const id = key(service, '2026-09-01');
      expect(screen.getByTestId(`eligibility-from-${id}`).textContent).toBe('from 01/Sep/2026');
      expect(screen.getByTestId(`eligibility-home-${id}`).textContent).toBe('—');
      expect(screen.queryByTestId(`eligibility-until-${id}`)).toBeNull();
    }
    expect(requests()).toContain(ROWS);
    expect(requests()).not.toContain(HISTORY);
  });

  it('shows the Myanmar names in Myanmar', async () => {
    routeFetch(fetchMock, {
      [ROWS]: json(200, { items: [TODAY[0] as EligibilityRow] }),
      [BRANCHES]: branchList,
      ...serviceRoutes,
    });
    renderPos(<EmployeeServicesTab employee={KO_AUNG} />, {
      me: ELIGIBILITY_PEOPLE.hnin,
      locale: 'my',
    });
    const section = await screen.findByTestId(`employee-services-branch-${branches.B3}`);
    expect(within(section).getByRole('heading').textContent).toBe('ပွိုင့် ၃.၀');
    expect(within(section).getByText('ဆံပင်ညှပ်')).toBeTruthy();
  });

  it('groups the rows of two branches under their own headings', async () => {
    routeFetch(fetchMock, {
      [ROWS]: json(200, {
        items: [row(services.HAIRCUT, '2026-09-01', { branch_id: branches.B1 }), TODAY[1]],
      }),
      [BRANCHES]: branchList,
      ...serviceRoutes,
    });
    renderPos(<EmployeeServicesTab employee={KO_AUNG} />, { me: ELIGIBILITY_PEOPLE.kyawZin });
    const first = await screen.findByTestId(`employee-services-branch-${branches.B1}`);
    expect(within(first).getByRole('heading').textContent).toBe('Point 1.0');
    const second = screen.getByTestId(`employee-services-branch-${branches.B3}`);
    expect(within(second).getByRole('heading').textContent).toBe('Point 3.0');
  });
});

describe('The Services tab — History (task 5.1)', () => {
  it('Scenario: History on — Haircut twice: until 04/Oct/2026 Home —, and from 05/Oct/2026 Home ✔', async () => {
    const early = row(services.HAIRCUT, '2026-09-01', { effective_to: '2026-10-04' });
    const late = row(services.HAIRCUT, '2026-10-05', { home_allowed: true });
    routeFetch(fetchMock, {
      [ROWS]: json(200, { items: [late, TODAY[1], TODAY[2]] }),
      [HISTORY]: json(200, { items: [early, late, TODAY[1], TODAY[2]] }),
      [BRANCHES]: branchList,
      ...serviceRoutes,
    });
    renderPos(<EmployeeServicesTab employee={KO_AUNG} />, { me: ELIGIBILITY_PEOPLE.hnin });
    await screen.findByTestId(`employee-services-branch-${branches.B3}`);
    expect(
      screen.queryByTestId(`eligibility-row-${key(services.HAIRCUT, '2026-09-01')}`),
    ).toBeNull();
    fireEvent.click(screen.getByTestId('employee-services-history'));
    await screen.findByTestId(`eligibility-row-${key(services.HAIRCUT, '2026-09-01')}`);
    const first = key(services.HAIRCUT, '2026-09-01');
    const second = key(services.HAIRCUT, '2026-10-05');
    expect(screen.getByTestId(`eligibility-from-${first}`).textContent).toBe('from 01/Sep/2026');
    expect(screen.getByTestId(`eligibility-until-${first}`).textContent).toBe('until 04/Oct/2026');
    expect(screen.getByTestId(`eligibility-home-${first}`).textContent).toBe('—');
    expect(screen.getByTestId(`eligibility-from-${second}`).textContent).toBe('from 05/Oct/2026');
    expect(screen.getByTestId(`eligibility-home-${second}`).textContent).toBe('✔');
    expect(requests()).toContain(HISTORY);
  });
});

describe('The Services tab — states (task 5.1)', () => {
  it('an employee with no rows shows the empty text', async () => {
    routeFetch(fetchMock, { [ROWS]: json(200, { items: [] }), [BRANCHES]: branchList });
    renderPos(<EmployeeServicesTab employee={KO_AUNG} />, { me: ELIGIBILITY_PEOPLE.hnin });
    expect(await screen.findByText('No services yet.')).toBeTruthy();
  });

  it('shows the loading state first', () => {
    fetchMock.mockImplementation(() => new Promise(() => undefined));
    renderPos(<EmployeeServicesTab employee={KO_AUNG} />, { me: ELIGIBILITY_PEOPLE.hnin });
    expect(screen.getByTestId('employee-services-loading')).toBeTruthy();
  });

  it('a failed read shows the error state with Retry, and Retry loads the rows', async () => {
    let answer = json(500, problem(500, 'internal_error'));
    routeFetch(fetchMock, { [ROWS]: () => answer, [BRANCHES]: branchList, ...serviceRoutes });
    renderPos(<EmployeeServicesTab employee={KO_AUNG} />, { me: ELIGIBILITY_PEOPLE.hnin });
    const retry = await screen.findByRole('button', { name: 'Retry' });
    answer = json(200, { items: TODAY });
    fireEvent.click(retry);
    await waitFor(() =>
      expect(screen.getByTestId(`employee-services-branch-${branches.B3}`)).toBeTruthy(),
    );
  });
});
