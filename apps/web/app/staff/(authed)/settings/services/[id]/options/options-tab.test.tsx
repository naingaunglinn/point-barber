// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FIXTURE_IDS } from '@point/shared/testing';

import { ServicePageFrame } from '../../../../../../../components/services/ServicePageFrame';
import { type Route, renderPos, routeFetch } from '../../../../../../../test/pos-render';
import { json, problem } from '../../../../../../../test/render';
import {
  BRANCH_LIST,
  CATEGORY,
  SERVICE_PEOPLE,
  SERVICES,
  serviceDetail,
} from '../../../../../../../test/service-fixtures';

// add-option-services tasks 6.1 – 6.3 — the Options tab (spec "The Options tab of the service form edits the
// groups and values" · AD-SVC-02 · AD-CMP-13 · AD-FORM-09 · AD-FORM-12 · ADR-012 · AD-PERM-02): Hair colour's groups
// and values with their Myanmar and English names, add / rename / reorder / remove, add group disabled at two, the
// whole `OptionsSet` on save, the warnings of the save, the refusals, and the text-only mode of Ma Hnin.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => `/settings/services/${FIXTURE_IDS.services.HAIR_COLOUR}/options`,
  useSearchParams: () => new URLSearchParams(),
}));
const { OptionsTab } = await import('./options-tab');

const { COLOUR, LENGTH } = FIXTURE_IDS.hairColour.groups;
const { BLACK, BROWN, SHORT, MEDIUM, LONG } = FIXTURE_IDS.hairColour.values;
const ID = FIXTURE_IDS.services.HAIR_COLOUR;
const SERVICE = `/api/v1/services/${ID}`;
const T1 = '2026-10-05T09:00:00.000+06:30';

const value = (id: string, order: number, mm: string, en: string | null) => ({
  id,
  name_mm: mm,
  name_en: en,
  sort_order: order,
});
const OPTIONS = {
  groups: [
    {
      id: COLOUR,
      name_mm: 'အရောင်',
      name_en: 'Colour',
      sort_order: 1,
      values: [value(BLACK, 1, 'အနက်', 'Black'), value(BROWN, 2, 'အညို', 'Brown')],
    },
    {
      id: LENGTH,
      name_mm: 'အရှည်',
      name_en: 'Length',
      sort_order: 2,
      values: [
        value(SHORT, 1, 'တို', 'Short'),
        value(MEDIUM, 2, 'အလတ်', 'Medium'),
        value(LONG, 3, 'ရှည်', 'Long'),
      ],
    },
  ],
  variants: [],
};
const hairColour = (options = OPTIONS) =>
  serviceDetail({
    ...SERVICES.haircut,
    id: ID,
    name_mm: 'ဆံပင်ဆိုးဆေး',
    name_en: 'Hair colour',
    pricing_mode: 2,
    options,
    updated_at: T1,
  });

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const serve = (routes: Record<string, Route> = {}, service = hairColour()) =>
  routeFetch(fetchMock, {
    'GET /api/v1/service-categories?status=0&status=1&include_counts=true': json(200, {
      items: [CATEGORY],
    }),
    'GET /api/v1/branches': json(200, { items: BRANCH_LIST }),
    [`GET ${SERVICE}`]: json(200, service),
    ...routes,
  });
const open = async (me = SERVICE_PEOPLE.kyawZin) => {
  renderPos(
    <ServicePageFrame id={ID}>
      <OptionsTab />
    </ServicePageFrame>,
    { me },
  );
  await screen.findByTestId('service-page');
};
const bodyOf = (method: string) => {
  const call = fetchMock.mock.calls.find(([, init]) => init?.method === method);
  return call === undefined ? undefined : (JSON.parse(String(call[1]?.body)) as unknown);
};
const type = (element: HTMLElement, text: string) =>
  fireEvent.change(element, { target: { value: text } });
async function save() {
  await act(async () => {
    fireEvent.click(screen.getByTestId('service-save'));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}
const PUT = `PUT ${SERVICE}/options`;
const saved = (extra: Record<string, unknown> = {}) =>
  json(200, { ...OPTIONS, warnings: [], ...extra });

describe('add-option-services · the Options tab', () => {
  it('Scenario: the admin sees Colour (Black, Brown) and Length (Short, Medium, Long) with both names; add group is disabled', async () => {
    serve();
    await open();
    const first = await screen.findByTestId('options-group-0');
    expect((within(first).getByTestId('options-group-mm-0') as HTMLInputElement).value).toBe(
      'အရောင်',
    );
    expect((within(first).getByTestId('options-group-en-0') as HTMLInputElement).value).toBe(
      'Colour',
    );
    expect((screen.getByTestId('options-value-mm-1-1') as HTMLInputElement).value).toBe('အလတ်');
    expect((screen.getByTestId('options-value-en-1-2') as HTMLInputElement).value).toBe('Long');
    expect((screen.getByTestId('options-add-group') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('options-group-limit')).toBeTruthy();
  });

  it('Scenario: adding Red sends the whole OptionsSet — ids kept, the new value without an id, a blank English name left out', async () => {
    serve({ [PUT]: saved() });
    await open();
    fireEvent.click(await screen.findByTestId('options-add-value-0'));
    type(screen.getByTestId('options-value-mm-0-2'), 'အနီ');
    type(screen.getByTestId('options-value-en-0-2'), 'Red');
    await save();
    await waitFor(() => expect(bodyOf('PUT')).toBeDefined());
    expect(bodyOf('PUT')).toStrictEqual({
      groups: [
        {
          id: COLOUR,
          name_mm: 'အရောင်',
          name_en: 'Colour',
          values: [
            { id: BLACK, name_mm: 'အနက်', name_en: 'Black' },
            { id: BROWN, name_mm: 'အညို', name_en: 'Brown' },
            { name_mm: 'အနီ', name_en: 'Red' },
          ],
        },
        {
          id: LENGTH,
          name_mm: 'အရှည်',
          name_en: 'Length',
          values: [
            { id: SHORT, name_mm: 'တို', name_en: 'Short' },
            { id: MEDIUM, name_mm: 'အလတ်', name_en: 'Medium' },
            { id: LONG, name_mm: 'ရှည်', name_en: 'Long' },
          ],
        },
      ],
    });
  });

  it('Scenario: rename and reorder — Long moves above Medium and Brown is renamed; the order of the body is the order on screen', async () => {
    serve({ [PUT]: saved() });
    await open();
    await screen.findByTestId('options-group-0');
    fireEvent.click(screen.getByTestId('options-value-1-2-up'));
    type(screen.getByTestId('options-value-en-0-1'), 'Chestnut');
    await save();
    await waitFor(() => expect(bodyOf('PUT')).toBeDefined());
    const body = bodyOf('PUT') as { groups: { values: { id?: string; name_en?: string }[] }[] };
    expect(body.groups[1]?.values.map((item) => item.id)).toStrictEqual([SHORT, LONG, MEDIUM]);
    expect(body.groups[0]?.values[1]).toMatchObject({ id: BROWN, name_en: 'Chestnut' });
  });

  it('Scenario: removing a value drops it from the body; the last value of a group cannot be removed', async () => {
    serve({ [PUT]: saved() });
    await open();
    await screen.findByTestId('options-group-0');
    fireEvent.click(screen.getByTestId('options-value-0-1-remove'));
    expect((screen.getByTestId('options-value-0-0-remove') as HTMLButtonElement).disabled).toBe(
      true,
    );
    await save();
    await waitFor(() => expect(bodyOf('PUT')).toBeDefined());
    const body = bodyOf('PUT') as { groups: { values: unknown[] }[] };
    expect(body.groups[0]?.values).toHaveLength(1);
  });

  it('Scenario: a blank Myanmar name is refused under its field, nothing is sent', async () => {
    serve({ [PUT]: saved() });
    await open();
    await screen.findByTestId('options-group-0');
    type(screen.getByTestId('options-value-mm-0-0'), '');
    await save();
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false);
    expect(
      within(screen.getByTestId('options-value-0-0')).getByText('This field is required.', {
        exact: false,
      }),
    ).toBeTruthy();
  });

  it('Scenario: the warnings of the save are listed under the form', async () => {
    serve({
      [PUT]: saved({
        warnings: [{ code: 'variants_archived_with_prices', params: { count: 2 }, items: [] }],
      }),
    });
    await open();
    await screen.findByTestId('options-group-0');
    fireEvent.click(screen.getByTestId('options-value-0-1-remove'));
    await save();
    const list = await screen.findByTestId('options-warnings');
    expect(list.textContent).toContain('2 option combinations were archived');
  });

  it('Scenario: 422 has_variant_prices is the alert above the form and the input stays', async () => {
    serve({ [PUT]: json(422, problem(422, 'has_variant_prices')) });
    await open();
    await screen.findByTestId('options-group-0');
    fireEvent.click(screen.getByTestId('options-group-1-remove'));
    await save();
    expect((await screen.findByTestId('service-alert')).textContent).toContain(
      'still has prices on its option combinations',
    );
    expect(screen.queryByTestId('options-group-1')).toBeNull();
  });

  it('Scenario: a server refusal naming a field shows under it (409 option_groups_limit on groups)', async () => {
    serve({
      [PUT]: json(
        400,
        problem(400, 'option_groups_limit', {
          errors: [{ field: 'groups', code: 'option_groups_limit' }],
        }),
      ),
    });
    await open();
    await screen.findByTestId('options-group-0');
    type(screen.getByTestId('options-group-en-0'), 'Colours');
    await save();
    expect((await screen.findByTestId('options-groups-error')).textContent).toContain(
      'needs 1 or 2 groups',
    );
  });

  it('Scenario: Ma Hnin (service.update at B3 only) sees the names as text — no input, no Save', async () => {
    serve();
    await open(SERVICE_PEOPLE.hnin);
    const text = await screen.findByTestId('service-values-options');
    expect(text.textContent).toContain('Colour');
    expect(text.textContent).toContain('အရောင်');
    expect(text.textContent).toContain('Medium');
    expect(screen.queryByTestId('service-save')).toBeNull();
    expect(screen.queryByTestId('options-group-mm-0')).toBeNull();
    expect(screen.queryByTestId('options-add-group')).toBeNull();
  });

  it('Scenario: a simple service has no groups — Save is refused until one is added', async () => {
    serve({}, hairColour({ groups: [], variants: [] }));
    await open();
    fireEvent.click(await screen.findByTestId('options-add-group'));
    expect(await screen.findByTestId('options-group-0')).toBeTruthy();
    await save();
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false);
  });
});
