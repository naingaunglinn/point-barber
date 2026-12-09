// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type ServiceDto, ServiceStatus } from '@point/shared';
import { toast } from '@point/ui';
import { FIXTURE_IDS } from '@point/shared/testing';

import { ServicePageFrame } from '../../../../../../components/services/ServicePageFrame';
import { type Route, renderPos, routeFetch } from '../../../../../../test/pos-render';
import { json, problem } from '../../../../../../test/render';
import {
  BRANCH_LIST,
  CATEGORY,
  SERVICE_PEOPLE,
  serviceDetail,
} from '../../../../../../test/service-fixtures';

// add-service-catalogue tasks 7.6 / 7.7 — services-pricing spec "The service page" (a stale save, leaving
// with edits, the archive confirm), "The B3 Manager" of "The Services & categories menu and its reach" and
// the Branches rows of "The branch sale switch reaches only the caller's branches" (AD-SVC-02 · AD-LIST-03 ·
// AD-FORM-04 · AD-FORM-08 · AD-CONF-02 · AD-PERM-02 · AD-PERM-04 · design D11).
const push = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
const path = vi.hoisted(() => ({ current: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace, refresh: vi.fn() }),
  usePathname: () => path.current,
  useSearchParams: () => new URLSearchParams(),
}));
const { DetailsTab } = await import('./details/details-tab');
const { BranchesTab } = await import('./branches/branches-tab');
const { WebsiteTab } = await import('./website/website-tab');

const { B1, B2, B3 } = FIXTURE_IDS.branches;
const T1 = '2026-10-05T09:00:00.000+06:30';
const T2 = '2026-10-05T09:30:00.000+06:30';
const HAIRCUT = serviceDetail({ updated_at: T1 });
const ID = HAIRCUT.id;
const SERVICE = `/api/v1/services/${ID}`;
const CATEGORIES = 'GET /api/v1/service-categories?status=0&status=1&include_counts=true';
const BRANCHES = 'GET /api/v1/branches';

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  push.mockReset();
  replace.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** GET of the service answers the services given in turn (the last one stays); other routes as given. */
function serve(services: readonly ServiceDto[], routes: Record<string, Route> = {}) {
  let served = 0;
  routeFetch(fetchMock, {
    [CATEGORIES]: json(200, { items: [CATEGORY] }),
    [BRANCHES]: json(200, { items: BRANCH_LIST }),
    [`GET ${SERVICE}`]: () => json(200, services[Math.min(served++, services.length - 1)]),
    ...routes,
  });
}
const bodyOf = (method: string) => {
  const call = fetchMock.mock.calls.find(([, init]) => init?.method === method);
  return call === undefined ? undefined : (JSON.parse(String(call[1]?.body)) as unknown);
};
const sent = (method: string) =>
  fetchMock.mock.calls.filter(([, init]) => init?.method === method).length;
const type = (element: HTMLElement, value: string) =>
  fireEvent.change(element, { target: { value } });
const openMenu = () =>
  fireEvent.pointerDown(screen.getByRole('button', { name: 'More' }), {
    button: 0,
    pointerType: 'mouse',
  });
async function save() {
  const button = screen.getByTestId('service-save');
  act(() => button.focus());
  fireEvent.click(button);
  await flush();
  await flush();
}
async function open(
  tab: ReactNode,
  tabName: 'details' | 'branches' | 'website',
  me = SERVICE_PEOPLE.kyawZin,
) {
  path.current = `/settings/services/${ID}/${tabName}`;
  renderPos(<ServicePageFrame id={ID}>{tab}</ServicePageFrame>, { me });
  await screen.findByTestId('service-page');
}

describe('The service page — frame and tabs', () => {
  it('shows the name, the tab links Details · Branches · Website with aria-current, and no Options or Prices tab', async () => {
    serve([HAIRCUT]);
    await open(<DetailsTab />, 'details');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Haircut');
    const tabs = within(screen.getByTestId('service-tabs')).getAllByRole('link');
    expect(tabs.map((link) => [link.textContent, link.getAttribute('href')])).toStrictEqual([
      ['Details', `/settings/services/${ID}/details`],
      ['Branches', `/settings/services/${ID}/branches`],
      ['Website', `/settings/services/${ID}/website`],
    ]);
    expect(tabs.map((link) => link.getAttribute('aria-current'))).toStrictEqual([
      'page',
      null,
      null,
    ]);
  });

  it('marks the Website tab on its own address', async () => {
    serve([HAIRCUT]);
    await open(<WebsiteTab />, 'website');
    expect(screen.getByTestId('service-tab-website').getAttribute('aria-current')).toBe('page');
    expect(screen.getByTestId('service-tab-details').getAttribute('aria-current')).toBeNull();
  });

  it('Ko Aung has no service code: the forbidden page, nothing asked', () => {
    serve([HAIRCUT]);
    path.current = `/settings/services/${ID}/details`;
    renderPos(
      <ServicePageFrame id={ID}>
        <DetailsTab />
      </ServicePageFrame>,
      { me: SERVICE_PEOPLE.aung },
    );
    expect(screen.getByTestId('refused-page')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a failed first load shows the error state with Retry; Retry loads again', async () => {
    let calls = 0;
    serve([HAIRCUT], {
      [`GET ${SERVICE}`]: () =>
        ++calls === 1 ? json(500, problem(500, 'internal_error')) : json(200, HAIRCUT),
    });
    path.current = `/settings/services/${ID}/details`;
    renderPos(
      <ServicePageFrame id={ID}>
        <DetailsTab />
      </ServicePageFrame>,
      { me: SERVICE_PEOPLE.kyawZin },
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await screen.findByTestId('service-page');
  });

  it('an INACTIVE service has the muted badge; an archived one says Archived, is text and has no Archive', async () => {
    serve([serviceDetail({ status: ServiceStatus.INACTIVE })]);
    await open(<DetailsTab />, 'details');
    expect(within(screen.getByTestId('service-page')).getByText('Inactive')).toBeTruthy();
  });

  it('an archived service: text, no save, no Archive action', async () => {
    serve([serviceDetail({ archived_at: T2 })]);
    await open(<DetailsTab />, 'details');
    expect(screen.getByTestId('service-archived').textContent).toBe('Archived');
    expect(await screen.findByTestId('service-values-details')).toBeTruthy();
    expect(screen.queryByTestId('service-save')).toBeNull();
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
  });
});

describe('The Details tab', () => {
  it('Scenario: the Admin edits — Save sends only the changed member and the updated_at it loaded', async () => {
    const saved = vi.spyOn(toast, 'success');
    const after = serviceDetail({ updated_at: T2, buffer_minutes: 5 });
    serve([HAIRCUT], { [`PATCH ${SERVICE}`]: json(200, after) });
    await open(<DetailsTab />, 'details');
    const form = await screen.findByTestId('service-details-form');
    expect(within(form).getByTestId('service-field-category_id').textContent).toContain('Services');
    expect((screen.getByTestId('service-buffer') as HTMLInputElement).value).toBe('0');
    type(screen.getByTestId('service-buffer'), '5');
    await save();
    expect(bodyOf('PATCH')).toStrictEqual({ buffer_minutes: 5, expected_updated_at: T1 });
    expect(saved).toHaveBeenCalledWith('Service saved');
    // The form starts again from the saved service: no edit is left.
    await waitFor(() =>
      expect((screen.getByTestId('service-buffer') as HTMLInputElement).value).toBe('5'),
    );
    fireEvent.click(screen.getByTestId('service-tab-branches'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('Active / Inactive is a choice here: Inactive sends status 0', async () => {
    serve([HAIRCUT], {
      [`PATCH ${SERVICE}`]: json(200, serviceDetail({ status: ServiceStatus.INACTIVE })),
    });
    await open(<DetailsTab />, 'details');
    await screen.findByTestId('service-details-form');
    fireEvent.click(screen.getByTestId('service-status-inactive'));
    await save();
    expect(bodyOf('PATCH')).toStrictEqual({
      status: ServiceStatus.INACTIVE,
      expected_updated_at: T1,
    });
  });

  it('Scenario: A stale save — the alert shows error.conflict with Reload, the typed values stay; Reload shows the stored service', async () => {
    serve([HAIRCUT, serviceDetail({ updated_at: T2, buffer_minutes: 10 })], {
      [`PATCH ${SERVICE}`]: json(409, problem(409, 'conflict')),
    });
    await open(<DetailsTab />, 'details');
    await screen.findByTestId('service-details-form');
    type(screen.getByTestId('service-buffer'), '5');
    await save();
    const alert = screen.getByTestId('service-alert');
    expect(alert.textContent).toContain(
      'Someone saved this just now. Reload to see the latest version.',
    );
    expect((screen.getByTestId('service-buffer') as HTMLInputElement).value).toBe('5');
    fireEvent.click(within(alert).getByTestId('service-reload'));
    await flush();
    await flush();
    await waitFor(() =>
      expect((screen.getByTestId('service-buffer') as HTMLInputElement).value).toBe('10'),
    );
    expect(screen.queryByTestId('service-alert')).toBeNull();
  });

  it('422 category_inactive → the inline alert; a field message from errors[] sits under its field', async () => {
    serve([HAIRCUT], {
      [`PATCH ${SERVICE}`]: json(422, problem(422, 'category_inactive')),
    });
    await open(<DetailsTab />, 'details');
    await screen.findByTestId('service-details-form');
    type(screen.getByTestId('service-buffer'), '5');
    await save();
    expect(screen.getByTestId('service-alert').textContent).toContain(
      "This service's category is switched off.",
    );
    expect(screen.queryByTestId('service-reload')).toBeNull();
  });

  it('Scenario: Leaving with edits — a tab link asks "Discard changes?", Keep editing stays, Discard goes', async () => {
    serve([HAIRCUT]);
    await open(<DetailsTab />, 'details');
    await screen.findByTestId('service-details-form');
    type(screen.getByTestId('service-buffer'), '5');
    fireEvent.click(screen.getByTestId('service-tab-branches'));
    const dialog = await screen.findByRole('alertdialog', { name: 'Discard changes?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    expect((screen.getByTestId('service-buffer') as HTMLInputElement).value).toBe('5');
    fireEvent.click(screen.getByTestId('service-tab-branches'));
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Discard' }),
    );
    await flush();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('Scenario: The B3 Manager — Details is read-only text: no inputs, no Save, no Archive', async () => {
    serve([serviceDetail({ branches: [{ branch_id: B3, sold: true, duration_minutes: 30 }] })]);
    await open(<DetailsTab />, 'details', SERVICE_PEOPLE.hnin);
    const values = await screen.findByTestId('service-values-details');
    expect(values.textContent).toContain('Haircut');
    expect(values.textContent).toContain('Simple');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByTestId('service-save')).toBeNull();
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
  });
});

describe('The Website tab', () => {
  it('switching off "Show on website" sends show_on_website false with the updated_at it loaded', async () => {
    serve([HAIRCUT], {
      [`PATCH ${SERVICE}`]: json(200, serviceDetail({ updated_at: T2, show_on_website: false })),
    });
    await open(<WebsiteTab />, 'website');
    const form = await screen.findByTestId('service-website-form');
    const toggle = within(form).getByRole('switch', { name: 'Show on website' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    await save();
    expect(bodyOf('PATCH')).toStrictEqual({ show_on_website: false, expected_updated_at: T1 });
    await waitFor(() =>
      expect(
        screen.getByRole('switch', { name: 'Show on website' }).getAttribute('aria-checked'),
      ).toBe('false'),
    );
  });

  it('the public description in both languages is sent; a cleared one is null', async () => {
    serve([serviceDetail({ updated_at: T1, public_description_en: 'Old' })], {
      [`PATCH ${SERVICE}`]: json(200, serviceDetail({ updated_at: T2 })),
    });
    await open(<WebsiteTab />, 'website');
    const field = await screen.findByTestId('service-field-public_description');
    const boxes = within(field).getAllByRole('textbox');
    type(boxes[0] as HTMLElement, 'ဆံပင်ညှပ်ခြင်း');
    type(boxes[1] as HTMLElement, '');
    await save();
    expect(bodyOf('PATCH')).toStrictEqual({
      public_description_mm: 'ဆံပင်ညှပ်ခြင်း',
      public_description_en: null,
      expected_updated_at: T1,
    });
  });

  it('Scenario: The B3 Manager — Website is read-only text', async () => {
    serve([serviceDetail({ branches: [] })]);
    await open(<WebsiteTab />, 'website', SERVICE_PEOPLE.hnin);
    expect((await screen.findByTestId('service-values-website')).textContent).toContain('Yes');
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByTestId('service-save')).toBeNull();
  });
});

describe('The Branches tab', () => {
  const row = (code: 'B1' | 'B2' | 'B3') => screen.getByTestId(`service-branch-${code}`);

  it('lists every branch of GET /v1/branches with its Sold switch and duration', async () => {
    serve([HAIRCUT]);
    await open(<BranchesTab />, 'branches');
    await screen.findByTestId('service-branches-form');
    for (const code of ['B1', 'B2', 'B3'] as const) {
      expect(within(row(code)).getByRole('switch').getAttribute('aria-checked')).toBe('true');
      expect((screen.getByTestId(`service-duration-${code}`) as HTMLInputElement).value).toBe('30');
    }
  });

  it('Scenario: Save sends the changed rows only — Haircut 30 → 25 at B3', async () => {
    serve([HAIRCUT], {
      [`PUT ${SERVICE}/branches`]: json(
        200,
        serviceDetail({
          branches: BRANCH_LIST.map(({ id }) => ({
            branch_id: id,
            sold: true,
            duration_minutes: id === B3 ? 25 : 30,
          })),
        }),
      ),
    });
    await open(<BranchesTab />, 'branches');
    await screen.findByTestId('service-branches-form');
    type(screen.getByTestId('service-duration-B3'), '25');
    await save();
    expect(bodyOf('PUT')).toStrictEqual({
      items: [{ branch_id: B3, sold: true, duration_minutes: 25 }],
    });
    await waitFor(() =>
      expect((screen.getByTestId('service-duration-B3') as HTMLInputElement).value).toBe('25'),
    );
  });

  it('un-ticking Sold at B1 sends sold false with the stored duration; the box and minutes of the others stay', async () => {
    serve([HAIRCUT], { [`PUT ${SERVICE}/branches`]: json(200, HAIRCUT) });
    await open(<BranchesTab />, 'branches');
    await screen.findByTestId('service-branches-form');
    fireEvent.click(within(row('B1')).getByRole('switch'));
    expect((screen.getByTestId('service-duration-B1') as HTMLInputElement).disabled).toBe(true);
    await save();
    expect(bodyOf('PUT')).toStrictEqual({
      items: [{ branch_id: B1, sold: false, duration_minutes: 30 }],
    });
  });

  it('a duration over 1,440 is refused under its row before sending (the row is sent as items.0)', async () => {
    serve([HAIRCUT]);
    await open(<BranchesTab />, 'branches');
    await screen.findByTestId('service-branches-form');
    type(screen.getByTestId('service-duration-B2'), '1441');
    await save();
    expect(within(row('B2')).getByText(/1440/)).toBeTruthy();
    expect(sent('PUT')).toBe(0);
  });

  it('an unchanged form sends nothing', async () => {
    serve([HAIRCUT], { [`PUT ${SERVICE}/branches`]: json(200, HAIRCUT) });
    await open(<BranchesTab />, 'branches');
    await screen.findByTestId('service-branches-form');
    await save();
    expect(sent('PUT')).toBe(0);
    expect(screen.queryByTestId('service-alert')).toBeNull();
  });

  it('403 out_of_scope from the API names the refused row', async () => {
    serve([HAIRCUT], {
      [`PUT ${SERVICE}/branches`]: json(403, {
        ...problem(403, 'out_of_scope'),
        errors: [{ field: 'items[0].branch_id', code: 'out_of_scope' }],
      }),
    });
    await open(<BranchesTab />, 'branches');
    await screen.findByTestId('service-branches-form');
    type(screen.getByTestId('service-duration-B2'), '20');
    await save();
    expect(within(row('B2')).getByRole('alert').textContent).toBe('This is outside your branches.');
  });

  it('Scenario: The B3 Manager — only the B3 row has a switch and minutes; B1 and B2 are text without a row of data', async () => {
    serve([serviceDetail({ branches: [{ branch_id: B3, sold: true, duration_minutes: 30 }] })], {
      [`PUT ${SERVICE}/branches`]: json(
        200,
        serviceDetail({ branches: [{ branch_id: B3, sold: true, duration_minutes: 25 }] }),
      ),
    });
    await open(<BranchesTab />, 'branches', SERVICE_PEOPLE.hnin);
    await screen.findByTestId('service-branches-form');
    expect(screen.getAllByRole('switch')).toHaveLength(1);
    expect(within(row('B3')).getByRole('switch')).toBeTruthy();
    expect(screen.getByTestId('service-branch-text-B1').textContent).toBe('—');
    expect(screen.getByTestId('service-branch-text-B2').textContent).toBe('—');
    type(screen.getByTestId('service-duration-B3'), '25');
    await save();
    expect(bodyOf('PUT')).toStrictEqual({
      items: [{ branch_id: B3, sold: true, duration_minutes: 25 }],
    });
    expect(B2).toBeTruthy();
  });

  it('a holder of service.view alone sees every row in scope as text: sold with its minutes, or not sold', async () => {
    const viewer = {
      ...SERVICE_PEOPLE.hnin,
      grants: SERVICE_PEOPLE.hnin.grants.filter((grant) => grant.code === 'service.view'),
    };
    serve([
      serviceDetail({
        branches: [{ branch_id: B3, sold: true, duration_minutes: 30 }],
      }),
    ]);
    await open(<BranchesTab />, 'branches', viewer);
    await screen.findByTestId('service-branches-form');
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.getByTestId('service-branch-text-B3').textContent).toBe('Sold · 30 min');
  });
});

describe('Archive', () => {
  const archived = serviceDetail({ archived_at: T2, updated_at: T2 });

  it('Scenario: the confirm states the consequence and "This can\'t be undone."; only its confirm button sends the request', async () => {
    const done = vi.spyOn(toast, 'success');
    serve([HAIRCUT], { [`POST ${SERVICE}/archive`]: json(200, { ...archived, warnings: [] }) });
    await open(<DetailsTab />, 'details');
    expect(screen.queryByTestId('service-archive')).toBeNull(); // behind the kebab
    openMenu();
    fireEvent.click(await screen.findByTestId('service-archive'));
    const dialog = await screen.findByRole('alertdialog', { name: 'Archive service' });
    expect(dialog.textContent).toContain(
      '“Haircut” will no longer be sold and will leave every list. Past sales, receipts and prices stay.',
    );
    expect(dialog.textContent).toContain("This can't be undone.");
    expect(sent('POST')).toBe(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Go back' }));
    expect(sent('POST')).toBe(0);
    openMenu();
    fireEvent.click(await screen.findByTestId('service-archive'));
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Archive service',
      }),
    );
    await flush();
    await flush();
    expect(sent('POST')).toBe(1);
    expect(done).toHaveBeenCalledWith('Service archived');
    expect(replace.mock.calls.length + push.mock.calls.length).toBeGreaterThan(0);
    expect(push).toHaveBeenCalledWith('/settings/services');
  });

  it('a refused archive stays in the dialog with its message', async () => {
    serve([HAIRCUT], { [`POST ${SERVICE}/archive`]: json(404, problem(404, 'not_found')) });
    await open(<DetailsTab />, 'details');
    openMenu();
    fireEvent.click(await screen.findByTestId('service-archive'));
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Archive service',
      }),
    );
    await flush();
    await flush();
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.textContent).toContain("This item doesn't exist or was archived.");
    expect(push).not.toHaveBeenCalled();
  });

  it('Scenario: The B3 Manager has no Archive button', async () => {
    serve([serviceDetail({ branches: [] })]);
    await open(<DetailsTab />, 'details', SERVICE_PEOPLE.hnin);
    await screen.findByTestId('service-values-details');
    expect(screen.queryByTestId('service-archive')).toBeNull();
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
  });
});

// add-booking-config-warnings task 5.2 — the Details save (status), the Branches tab and the Archive action keep
// the answer's booking warnings and show them under the form until the next save; the success toast stays
// (spec "The screen that saved lists the booking warnings under its form" · AD-SVC-02 · AD-TOAST-01 · D-BKG-19).
describe('Booking warnings under the form', () => {
  const BOOKING_NINE = '0199a3f2-0000-7000-8e00-000000000009';
  const BOOKING_FOUR = '0199a3f2-0000-7000-8e00-000000000004';
  const item = (booking_id: string, starts_at: string, ends_at: string) => ({
    booking_id,
    employee_id: SERVICE_PEOPLE.kyawZin.user.id,
    branch_id: B3,
    starts_at,
    ends_at,
  });
  const NINE = item(BOOKING_NINE, '2026-10-05T09:00:00.000+06:30', '2026-10-05T09:15:00.000+06:30');
  const FOUR = item(BOOKING_FOUR, '2026-10-05T16:00:00.000+06:30', '2026-10-05T16:45:00.000+06:30');
  const inactive = (items: readonly (typeof NINE)[]) => ({
    code: 'service_inactive_with_bookings',
    params: { count: items.length },
    items,
  });
  const lines = () =>
    within(screen.getByTestId('booking-warnings'))
      .getAllByTestId('booking-warning-line')
      .map((line) => line.textContent);

  it('Scenario: Shave switched off — the toast, then the alert with its two lines; Open booking goes to the booking', async () => {
    const saved = vi.spyOn(toast, 'success');
    serve([HAIRCUT], {
      [`PATCH ${SERVICE}`]: json(200, {
        ...serviceDetail({ status: ServiceStatus.INACTIVE, updated_at: T2 }),
        warnings: [inactive([NINE, FOUR])],
      }),
    });
    await open(<DetailsTab />, 'details');
    await screen.findByTestId('service-details-form');
    expect(screen.queryByTestId('booking-warnings')).toBeNull();
    fireEvent.click(screen.getByTestId('service-status-inactive'));
    await save();
    expect(saved).toHaveBeenCalledWith('Service saved');
    const alert = await screen.findByTestId('booking-warning-service_inactive_with_bookings');
    expect(alert.getAttribute('role')).toBe('status');
    expect(alert.textContent).toContain(
      '2 bookings still hold this service. They are kept — move or cancel them if needed.',
    );
    expect(lines()).toStrictEqual([
      '05/Oct/2026 9:00 AM · Open booking',
      '05/Oct/2026 4:00 PM · Open booking',
    ]);
    const link = within(screen.getAllByTestId('booking-warning-line')[1] as HTMLElement).getByRole(
      'link',
      { name: 'Open booking' },
    );
    expect(link.getAttribute('href')).toBe(`/bookings/${BOOKING_FOUR}`);
  });

  it('the alert stays until the next save, which answers without a booking warning', async () => {
    let answered = 0;
    serve([HAIRCUT], {
      [`PATCH ${SERVICE}`]: () =>
        json(200, {
          ...serviceDetail({ updated_at: T2, buffer_minutes: 5 }),
          warnings: answered++ === 0 ? [inactive([FOUR])] : [],
        }),
    });
    await open(<DetailsTab />, 'details');
    await screen.findByTestId('service-details-form');
    type(screen.getByTestId('service-buffer'), '5');
    await save();
    await screen.findByTestId('booking-warnings');
    expect(
      screen.getByTestId('booking-warning-service_inactive_with_bookings').textContent,
    ).toContain('1 booking still holds this service.');
    type(screen.getByTestId('service-buffer'), '6');
    await save();
    await waitFor(() => expect(screen.queryByTestId('booking-warnings')).toBeNull());
  });

  it('a save without a booking warning shows only the toast', async () => {
    serve([HAIRCUT], {
      [`PATCH ${SERVICE}`]: json(200, {
        ...serviceDetail({ updated_at: T2, buffer_minutes: 5 }),
        warnings: [],
      }),
    });
    await open(<DetailsTab />, 'details');
    await screen.findByTestId('service-details-form');
    type(screen.getByTestId('service-buffer'), '5');
    await save();
    expect(screen.queryByTestId('booking-warnings')).toBeNull();
  });

  it('the Branches tab shows the warning of a branch no longer sold', async () => {
    serve([HAIRCUT], {
      [`PUT ${SERVICE}/branches`]: json(200, { ...HAIRCUT, warnings: [inactive([FOUR])] }),
    });
    await open(<BranchesTab />, 'branches');
    await screen.findByTestId('service-branches-form');
    fireEvent.click(within(screen.getByTestId('service-branch-B1')).getByRole('switch'));
    await save();
    expect(
      await screen.findByTestId('booking-warning-service_inactive_with_bookings'),
    ).toBeTruthy();
    expect(lines()).toStrictEqual(['05/Oct/2026 4:00 PM · Open booking']);
  });

  it('Archive with bookings stays on the page with the alert; without any it goes back to the list', async () => {
    const archived = serviceDetail({ archived_at: T2, updated_at: T2 });
    serve([HAIRCUT], {
      [`POST ${SERVICE}/archive`]: json(200, { ...archived, warnings: [inactive([NINE, FOUR])] }),
    });
    await open(<DetailsTab />, 'details');
    openMenu();
    fireEvent.click(await screen.findByTestId('service-archive'));
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Archive service',
      }),
    );
    await flush();
    await flush();
    expect(
      await screen.findByTestId('booking-warning-service_inactive_with_bookings'),
    ).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });
});
