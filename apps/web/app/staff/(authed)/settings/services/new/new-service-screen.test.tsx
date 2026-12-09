// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { toast } from '@point/ui';
import { FIXTURE_IDS } from '@point/shared/testing';

import { renderPos, routeFetch } from '../../../../../../test/pos-render';
import { json, problem } from '../../../../../../test/render';
import {
  BRANCH_LIST,
  CATEGORY,
  SERVICE_PEOPLE,
  serviceDetail,
} from '../../../../../../test/service-fixtures';

// add-service-catalogue task 7.5 — services-pricing spec "The service page" (Create and open · Leaving with
// edits) and "The Services & categories menu and its reach" (AD-SVC-02 · AD-FORM-01 … 05 · AD-FORM-08 ·
// AD-PERM-02 · design D11).
const push = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace, refresh: vi.fn() }),
  usePathname: () => '/settings/services/new',
  useSearchParams: () => new URLSearchParams(),
}));
const { NewServiceScreen } = await import('./new-service-screen');

const { B1, B3 } = FIXTURE_IDS.branches;
const CATEGORIES = 'GET /api/v1/service-categories?status=0&status=1&include_counts=true';
const BRANCHES = 'GET /api/v1/branches';
const CREATE = 'POST /api/v1/services';
const KIDS = serviceDetail({
  id: '0199a3f2-0000-7000-8002-0000000000a1',
  name_mm: 'ကလေးဆံပင်ညှပ်',
  name_en: 'Kids haircut',
  branches: [{ branch_id: B3, sold: true, duration_minutes: 20 }],
});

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
const serve = (extra: Parameters<typeof routeFetch>[1] = {}) =>
  routeFetch(fetchMock, {
    [CATEGORIES]: json(200, { items: [CATEGORY] }),
    [BRANCHES]: json(200, { items: BRANCH_LIST }),
    ...extra,
  });
const field = (member: string) => screen.getByTestId(`service-field-${member}`);
const type = (element: HTMLElement, value: string) =>
  fireEvent.change(element, { target: { value } });
const messageOf = (element: HTMLElement) =>
  document.getElementById(element.getAttribute('aria-describedby')?.split(' ')[0] ?? '')
    ?.textContent;
const sentBody = () => {
  const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
  return JSON.parse(String(call?.[1]?.body)) as unknown;
};
async function save() {
  const button = screen.getByTestId('service-save');
  act(() => button.focus());
  fireEvent.click(button);
  await flush();
  await flush();
}
async function openForm(me = SERVICE_PEOPLE.kyawZin) {
  renderPos(<NewServiceScreen />, { me });
  await screen.findByTestId('service-form');
}
async function fillKids() {
  fireEvent.click(screen.getByTestId(`service-category-${CATEGORY.id}`));
  type(within(field('name')).getAllByRole('textbox')[0] as HTMLElement, 'ကလေးဆံပင်ညှပ်');
  type(within(field('name')).getAllByRole('textbox')[1] as HTMLElement, 'Kids haircut');
  fireEvent.click(screen.getByTestId('service-sold-B3'));
  type(screen.getByTestId('service-duration-B3'), '20');
}

describe('New service — the form', () => {
  it('has the Details and Branches sections, Simple pricing chosen and an asterisk on category and name only', async () => {
    serve();
    await openForm();
    const form = screen.getByTestId('service-form');
    expect(
      within(form)
        .getAllByRole('heading', { level: 2 })
        .map((h) => h.textContent),
    ).toStrictEqual(['Details', 'Branches']);
    expect(screen.getByTestId('service-pricing-simple').getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByTestId('options-group-0')).toBeNull();
    const marks = [...form.querySelectorAll('span')].filter(
      (span) => span.textContent === '*' && span.className.includes('text-destructive'),
    );
    expect(marks).toHaveLength(2);
    expect(field('category_id').textContent).toContain('Services');
    // Every branch of GET /v1/branches, none sold yet, minutes locked until ticked.
    expect(within(screen.getByTestId('service-branches')).getAllByRole('listitem')).toHaveLength(3);
    expect((screen.getByTestId('service-duration-B3') as HTMLInputElement).disabled).toBe(true);
    // A new service is not "Active / Inactive": that choice is for a saved one.
    expect(screen.queryByTestId('service-field-status')).toBeNull();
  });

  it('Scenario: Create and open — U Kyaw Zin saves Kids haircut with B3 at 20 minutes; the service page opens on Details', async () => {
    const saved = vi.spyOn(toast, 'success');
    serve({ [CREATE]: json(201, KIDS) });
    await openForm();
    await fillKids();
    await save();
    expect(sentBody()).toStrictEqual({
      category_id: CATEGORY.id,
      name_mm: 'ကလေးဆံပင်ညှပ်',
      name_en: 'Kids haircut',
      pricing_mode: 1,
      buffer_minutes: 0,
      show_on_website: true,
      branches: [{ branch_id: B3, sold: true, duration_minutes: 20 }],
    });
    expect(saved).toHaveBeenCalledWith('Service saved');
    // The page takes the place of the guard's history entry, with no question (add-unsaved-changes-guard).
    expect(replace).toHaveBeenCalledWith(`/settings/services/${KIDS.id}/details`);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('shows what is missing under the fields and sends nothing', async () => {
    serve();
    await openForm();
    fireEvent.click(screen.getByTestId('service-sold-B1'));
    await save();
    expect(messageOf(within(field('name')).getAllByRole('textbox')[0] as HTMLElement)).toBe(
      'This field is required.',
    );
    expect(messageOf(screen.getByTestId('service-duration-B1'))).toBe('This field is required.');
    expect(within(field('category_id')).getByText('This field is required.')).toBeTruthy();
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });

  it('a buffer over 120 shows the API bound under the buffer', async () => {
    serve();
    await openForm();
    await fillKids();
    type(screen.getByTestId('service-buffer'), '121');
    await save();
    expect(messageOf(screen.getByTestId('service-buffer'))).toMatch(/120/);
  });

  it('409 already_exists → the message sits under Name, the typed values stay', async () => {
    serve({ [CREATE]: json(409, problem(409, 'already_exists')) });
    await openForm();
    await fillKids();
    await save();
    expect(
      within(field('name')).getByText('This already exists. Check the value and try again.'),
    ).toBeTruthy();
    expect((within(field('name')).getAllByRole('textbox')[1] as HTMLInputElement).value).toBe(
      'Kids haircut',
    );
  });

  it('422 category_inactive → the inline alert at the top, not a field message', async () => {
    serve({ [CREATE]: json(422, problem(422, 'category_inactive')) });
    await openForm();
    await fillKids();
    await save();
    const alert = screen.getByTestId('service-alert');
    expect(alert.textContent).toContain("This service's category is switched off.");
    expect(within(alert).queryByTestId('service-reload')).toBeNull();
  });

  it('422 options_required → the inline alert at the top', async () => {
    serve({ [CREATE]: json(422, problem(422, 'options_required')) });
    await openForm();
    await fillKids();
    await save();
    expect(screen.getByTestId('service-alert').textContent).toContain(
      'A service priced by options needs its options.',
    );
  });

  it('choosing Options shows the groups section with one empty group; Simple hides it again', async () => {
    serve();
    await openForm();
    fireEvent.click(screen.getByTestId('service-pricing-options'));
    const form = screen.getByTestId('service-form');
    expect(
      within(form)
        .getAllByRole('heading', { level: 2 })
        .map((h) => h.textContent),
    ).toStrictEqual(['Details', 'Options', 'Branches']);
    expect(screen.getByTestId('options-group-0')).toBeTruthy();
    expect(screen.getByTestId('options-value-0-0')).toBeTruthy();
    fireEvent.click(screen.getByTestId('service-pricing-simple'));
    expect(screen.queryByTestId('options-group-0')).toBeNull();
  });

  it('Scenario: Create with options — Hair colour with Colour: Black, Red is sent with `options` and pricing_mode 2', async () => {
    serve({ [CREATE]: json(201, KIDS) });
    await openForm();
    await fillKids();
    fireEvent.click(screen.getByTestId('service-pricing-options'));
    type(screen.getByTestId('options-group-mm-0'), 'အရောင်');
    type(screen.getByTestId('options-group-en-0'), 'Colour');
    type(screen.getByTestId('options-value-mm-0-0'), 'အနက်');
    type(screen.getByTestId('options-value-en-0-0'), 'Black');
    fireEvent.click(screen.getByTestId('options-add-value-0'));
    type(screen.getByTestId('options-value-mm-0-1'), 'အနီ');
    await save();
    expect(sentBody()).toStrictEqual({
      category_id: CATEGORY.id,
      name_mm: 'ကလေးဆံပင်ညှပ်',
      name_en: 'Kids haircut',
      pricing_mode: 2,
      buffer_minutes: 0,
      show_on_website: true,
      branches: [{ branch_id: B3, sold: true, duration_minutes: 20 }],
      options: {
        groups: [
          {
            name_mm: 'အရောင်',
            name_en: 'Colour',
            values: [{ name_mm: 'အနက်', name_en: 'Black' }, { name_mm: 'အနီ' }],
          },
        ],
      },
    });
  });

  it('Options with a blank group name is refused under the field before anything is sent', async () => {
    serve({ [CREATE]: json(201, KIDS) });
    await openForm();
    await fillKids();
    fireEvent.click(screen.getByTestId('service-pricing-options'));
    await save();
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0);
    expect(
      within(screen.getByTestId('options-group-0')).getAllByText('This field is required.').length,
    ).toBeGreaterThan(0);
  });

  it('422 options_required with Options chosen → the inline alert at the top', async () => {
    serve({ [CREATE]: json(422, problem(422, 'options_required')) });
    await openForm();
    await fillKids();
    fireEvent.click(screen.getByTestId('service-pricing-options'));
    type(screen.getByTestId('options-group-mm-0'), 'အရောင်');
    type(screen.getByTestId('options-value-mm-0-0'), 'အနက်');
    await save();
    expect(screen.getByTestId('service-alert').textContent).toContain(
      'A service priced by options needs its options.',
    );
  });

  it('Scenario: Leaving with edits — Cancel asks "Discard changes?"; Keep editing keeps the input', async () => {
    serve();
    await openForm();
    type(screen.getByTestId('service-buffer'), '5');
    fireEvent.click(screen.getByTestId('service-cancel'));
    const dialog = await screen.findByRole('alertdialog', { name: 'Discard changes?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    expect(push).not.toHaveBeenCalled();
    expect((screen.getByTestId('service-buffer') as HTMLInputElement).value).toBe('5');
  });

  it('an untouched form leaves at once', async () => {
    serve();
    await openForm();
    fireEvent.click(screen.getByTestId('service-cancel'));
    expect(push).toHaveBeenCalledWith('/settings/services');
  });

  it('Scenario: A manager has no New service — Ma Hnin gets the forbidden page and nothing is asked', () => {
    serve();
    renderPos(<NewServiceScreen />, { me: SERVICE_PEOPLE.hnin });
    expect(screen.getByTestId('refused-page')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a failed load of the branches shows the error state with Retry', async () => {
    serve({ [BRANCHES]: json(500, problem(500, 'internal_error')) });
    renderPos(<NewServiceScreen />, { me: SERVICE_PEOPLE.kyawZin });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy());
    expect(screen.queryByTestId('service-form')).toBeNull();
  });

  it('shows the Myanmar texts', async () => {
    serve();
    renderPos(<NewServiceScreen />, { me: SERVICE_PEOPLE.kyawZin, locale: 'my' });
    await screen.findByTestId('service-form');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('ဝန်ဆောင်မှုအသစ်');
    expect(B1).toBeTruthy();
  });
});
