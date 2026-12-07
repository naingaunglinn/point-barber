// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type CompanyDto,
  CompanyStatus,
  type MeResponse,
  ScopeType,
  companySchema,
} from '@point/shared';

import { IDS, meOf } from '../../../../../test/pos-fixtures';
import { type Route, routeFetch } from '../../../../../test/pos-render';
import { json, renderStaff } from '../../../../../test/render';
import { overviewOf } from '../../../../../test/website-fixtures';

// add-website-management task 8.2 — spec "Team, services, company info and booking QR screens reuse their owners'
// forms" (AD-WEB-02 · P1.CO.02 · `add-company-profile` Non-goals): `/website/company` shows the company form of
// Settings › Company, read-only without `company.update`, and its save raises the website toast "Saved — live on
// the website within a few seconds" with *View on website* instead of the settings toast.
const open = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => '/website/company',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('../../../../../lib/session/navigate', () => ({ navigation: { assign: vi.fn(), open } }));
const toastSuccess = vi.hoisted(() => vi.fn());
vi.mock('@point/ui', async (load) => {
  const ui = await load<typeof import('@point/ui')>();
  return { ...ui, toast: { ...ui.toast, success: toastSuccess } };
});
const { SessionLayer } = await import('../../../../../lib/session/session-layer');
const { WebsiteCompanyScreen } = await import('./company-screen');

const AT_9 = '2026-10-05T09:00:00.000+06:30';
const company = (overrides: Partial<CompanyDto> = {}): CompanyDto =>
  companySchema.parse({
    id: '0199a3f2-0000-7000-8000-000000000c01',
    name_mm: 'ပွိုင့် ဘာဘာရှော့',
    name_en: 'Point Barbershop',
    logo_url: null,
    phone: null,
    email: null,
    address_mm: null,
    address_en: null,
    website_url: null,
    social_links: {},
    status: CompanyStatus.ACTIVE,
    updated_at: AT_9,
    ...overrides,
  });

const grant = (code: string) => ({ code, scope_type: ScopeType.COMPANY, branch_ids: [] });
const person = (grants: MeResponse['grants']): MeResponse =>
  meOf({ user: { ...meOf().user, ui_language: 2 }, grants });
const ADMIN = person(
  ['company.view', 'company.update', 'website.view', 'website.update'].map(grant),
);
const VIEWER = person([
  { code: 'company.view', scope_type: ScopeType.BRANCHES, branch_ids: [IDS.B3] },
]);
const BARBER = person([
  { code: 'sale.create', scope_type: ScopeType.BRANCHES, branch_ids: [IDS.B3] },
]);

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  toastSuccess.mockReset();
  open.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

function renderScreen(me: MeResponse, routes: Record<string, Route> = {}) {
  routeFetch(fetchMock, {
    'GET /api/v1/me': json(200, me),
    'GET /api/v1/me/visits?status=1&status=2': json(200, { items: [] }),
    'GET /api/v1/company': json(200, company()),
    'GET /api/v1/website': json(200, overviewOf()),
    ...routes,
  });
  return renderStaff(
    <SessionLayer locale="en">
      <WebsiteCompanyScreen />
    </SessionLayer>,
    { locale: 'en' },
  );
}

describe('Website › Company info', () => {
  it('the company form of Settings under the title "Company info"', async () => {
    renderScreen(ADMIN);
    expect(await screen.findByTestId('company-form')).toBeTruthy();
    expect(document.title).toBe('Company info');
    expect((screen.getByTestId('company-name-mm') as HTMLInputElement).value).toBe(
      'ပွိုင့် ဘာဘာရှော့',
    );
  });

  it('Scenario: Company info saved from the website menu — PATCH /company and the live toast', async () => {
    renderScreen(ADMIN, {
      'PATCH /api/v1/company': json(200, company({ phone: '09 400 000 111' })),
    });
    await screen.findByTestId('company-form');
    const phone = screen.getByTestId('company-phone');
    fireEvent.change(phone, { target: { value: '09 400 000 111' } });
    fireEvent.blur(phone, { relatedTarget: document.body });
    fireEvent.click(screen.getByTestId('company-save'));
    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith(
        'Saved — live on the website within a few seconds',
        expect.objectContaining({ label: 'View on website' }),
      ),
    );
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH');
    expect(String(patch?.[0])).toBe('/api/v1/company');
    expect(JSON.parse(String(patch?.[1]?.body))).toMatchObject({ phone: '09 400 000 111' });
    expect(toastSuccess).not.toHaveBeenCalledWith('Saved.');
  });

  it('View on website opens the site address in a new tab', async () => {
    renderScreen(ADMIN, {
      'PATCH /api/v1/company': json(200, company({ phone: '09 400 000 111' })),
    });
    await screen.findByTestId('company-form');
    const phone = screen.getByTestId('company-phone');
    fireEvent.change(phone, { target: { value: '09 400 000 111' } });
    fireEvent.blur(phone, { relatedTarget: document.body });
    fireEvent.click(screen.getByTestId('company-save'));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalled());
    const action = toastSuccess.mock.calls[0]?.[1] as { onPress: () => void };
    action.onPress();
    expect(open).toHaveBeenCalledWith('https://point.test');
  });

  it('a branch-scope holder of company.view reads the values as text, no Save', async () => {
    renderScreen(VIEWER);
    const view = await screen.findByTestId('company-read-only');
    expect(within(view).getByText('ပွိုင့် ဘာဘာရှော့')).toBeTruthy();
    expect(screen.queryByTestId('company-save')).toBeNull();
  });

  it('no company code — the no-access page', async () => {
    renderScreen(BARBER);
    expect(await screen.findByTestId('refused-page')).toBeTruthy();
  });
});
