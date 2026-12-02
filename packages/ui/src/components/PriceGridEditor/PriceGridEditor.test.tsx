import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { moneyFromWire, moneyToWire } from '@point/shared';

import { BRANCHES, HAIR_COLOUR_GRID, SERVICES } from '../../catalogue/fixtures';
import { ClockProvider } from '../../providers/clock';
import { FormatProvider } from '../../providers/format';
import { renderIntl } from '../../test/intl';
import type { OptionGroup } from '../OptionPicker/OptionPicker';
import {
  PriceGridEditor,
  type BarberPriceCell,
  type GridBarber,
  type PriceCell,
  type PriceGridGroups,
} from './PriceGridEditor';

// ui-foundation "PriceGridEditor distinguishes not sold, zero and the inherited home price" (AD-CMP-13 ·
// D-SVC-05 · D-SVC-06 · D-SVC-08 · design D10), on spec-fixtures.md §3 and §8.
const name = (en: string) => ({ mm: en, en });
const COLOUR: OptionGroup = {
  id: 'colour',
  name: name('Colour'),
  values: HAIR_COLOUR_GRID.colours.map((c) => ({ id: c, name: name(c) })),
};
const LENGTH: OptionGroup = {
  id: 'length',
  name: name('Length'),
  values: HAIR_COLOUR_GRID.lengths.map((l) => ({ id: l, name: name(l) })),
};
const GRID_CELLS: readonly PriceCell[] = HAIR_COLOUR_GRID.cells.map((c) => ({
  valueIds: [c.colour, c.length],
  price_amount: c.price,
  duration_minutes: c.minutes,
}));
const GRID_BRANCHES = BRANCHES.map((b) => ({
  id: b.code,
  code: b.code,
  name_mm: b.name_mm,
  name_en: b.name_en,
}));

function editor(overrides: Partial<Parameters<typeof PriceGridEditor>[0]> = {}) {
  const onChange = vi.fn();
  renderIntl(
    <ClockProvider now="2026-10-05T10:42:00+06:30">
      <FormatProvider locale="en" profile="app">
        <PriceGridEditor
          mode="options"
          groups={[COLOUR, LENGTH]}
          branches={GRID_BRANCHES}
          branchId="B3"
          location="shop"
          cells={GRID_CELLS}
          defaultDurationMinutes={90}
          onChange={onChange}
          {...overrides}
        />
      </FormatProvider>
    </ClockProvider>,
  );
  return onChange;
}

const price = (label: string) => screen.getByRole('textbox', { name: label }) as HTMLInputElement;

// The grid renders every cell of a branch × location × barber table: one test reached 5.3 s in a full
// `pnpm test` on 8 cores against the 5 s default, so this suite gets 10 s (measured on #18, 02/Nov/2026).
describe('PriceGridEditor', { timeout: 10_000 }, () => {
  it('lays out Colour as rows and Length as columns with branch and Shop / Home tabs', () => {
    editor();
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'Short',
      'Medium',
      'Long',
    ]);
    expect(screen.getAllByRole('rowheader').map((th) => th.textContent)).toEqual([
      'Black',
      'Brown',
    ]);
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Point 1.0',
      'Point 2.0',
      'Point 3.0',
      'Shop',
      'Home',
    ]);
    expect(price('Black Short').value).toBe('25,000');
  });

  it('Scenario: Empty and zero in the Shop grid — Brown · Long shows — "Not sold here" and is null; 0 is a price', () => {
    const onChange = editor();
    const long = price('Brown Long');
    expect(long.value).toBe('');
    expect(long.getAttribute('placeholder')).toBe('—');
    expect(long.getAttribute('title')).toBe('Not sold here');
    expect(
      document.getElementById(long.getAttribute('aria-describedby')?.split(' ')[0] ?? '')
        ?.textContent,
    ).toBe('Not sold here');
    fireEvent.change(price('Brown Short'), { target: { value: '0' } });
    const cells = onChange.mock.lastCall?.[0] as PriceCell[];
    const short = cells.find((c) => c.valueIds.join() === 'Brown,Short');
    const longCell = cells.find((c) => c.valueIds.join() === 'Brown,Long');
    expect(short?.price_amount === null ? null : moneyToWire(short!.price_amount)).toBe(0);
    expect(longCell?.price_amount).toBeNull();
  });

  it('Scenario: Home cell inherits the shop price — "Uses shop price · 7,000 Ks", reported null', () => {
    const shop: PriceCell = {
      valueIds: [],
      price_amount: SERVICES.haircut.prices.B2,
      duration_minutes: null,
    };
    editor({
      mode: 'simple',
      groups: [],
      branchId: 'B2',
      location: 'home',
      cells: [],
      shopCells: [shop],
      defaultDurationMinutes: 30,
    });
    // A grid without option groups names its one price field by the tab: Home here.
    const home = screen.getByRole('textbox', { name: 'Home' }) as HTMLInputElement;
    expect(home.value).toBe('');
    expect(home.getAttribute('placeholder')).toBe('Uses shop price · 7,000 Ks');
    expect(home.getAttribute('title')).toBeNull();
  });

  it('Scenario: Effective date — "Change prices from" shows 06/Oct/2026 with the default clock', () => {
    editor();
    expect(
      (screen.getByRole('textbox', { name: 'Change prices from' }) as HTMLInputElement).value,
    ).toBe('06/Oct/2026');
  });

  it('takes a duration in whole minutes and the service default as the placeholder', () => {
    const onChange = editor();
    const minutes = screen.getByRole('textbox', {
      name: 'Black Short min',
    }) as HTMLInputElement;
    expect(minutes.value).toBe('90');
    fireEvent.change(minutes, { target: { value: '၆၀' } });
    const cells = onChange.mock.lastCall?.[0] as PriceCell[];
    expect(cells.find((c) => c.valueIds.join() === 'Black,Short')?.duration_minutes).toBe(60);
    expect(
      (screen.getByRole('textbox', { name: 'Brown Long min' }) as HTMLInputElement).placeholder,
    ).toBe('90');
  });

  it('reports a branch, the location and copy from branch', () => {
    const onBranchChange = vi.fn();
    const onLocationChange = vi.fn();
    editor({ onBranchChange, onLocationChange, onCopyFromBranch: () => {} });
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Point 1.0' }), { button: 0 });
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Home' }), { button: 0 });
    expect(onBranchChange).toHaveBeenCalledWith('B1');
    expect(onLocationChange).toHaveBeenCalledWith('home');
    expect(screen.getByRole('button', { name: 'Copy from branch…' })).toBeDefined();
  });

  it('shows the cells as text in read-only mode', () => {
    editor({ readOnly: true });
    expect(document.querySelector('[data-slot="price-grid"] input')).toBeNull();
    expect(screen.getByText('25,000 Ks')).toBeDefined();
    expect(screen.getByText('—').getAttribute('title')).toBe('Not sold here');
  });

  it('Scenario: A third option group does not compile', () => {
    const two: PriceGridGroups = [COLOUR, LENGTH];
    // @ts-expect-error -- at most 2 option groups (AD-CMP-13).
    const three: PriceGridGroups = [COLOUR, LENGTH, COLOUR];
    expect([two, three]).toHaveLength(2);
  });
});

// add-service-prices task 7.1 — the barber rows (AD-CMP-13 · D-SVC-03 · D-SVC-05 · AD-A11Y-04 · design D10):
// Haircut at B3 is 8,000 and Ko Aung's own price is 10,000.
const BARBERS: readonly GridBarber[] = [
  { id: 'E004', name: { mm: 'ကိုအောင်', en: 'Ko Aung' } },
  { id: 'E005', name: { mm: 'ကိုမင်း', en: 'Ko Min' } },
];
const BRANCH_CELL: PriceCell = {
  valueIds: [],
  price_amount: moneyFromWire(8000),
  duration_minutes: null,
};
const KO_AUNG_CELL: BarberPriceCell = {
  employeeId: 'E004',
  price_amount: moneyFromWire(10000),
  duration_minutes: null,
};

function barberEditor(overrides: Partial<Parameters<typeof PriceGridEditor>[0]> = {}) {
  const onChange = vi.fn();
  const onBarberCellsChange = vi.fn();
  renderIntl(
    <ClockProvider now="2026-10-05T10:42:00+06:30">
      <FormatProvider locale="en" profile="app">
        <PriceGridEditor
          mode="simple"
          groups={[]}
          branches={GRID_BRANCHES}
          branchId="B3"
          location="shop"
          cells={[BRANCH_CELL]}
          barbers={BARBERS}
          barberCells={[KO_AUNG_CELL]}
          defaultDurationMinutes={30}
          onChange={onChange}
          onBarberCellsChange={onBarberCellsChange}
          {...overrides}
        />
      </FormatProvider>
    </ClockProvider>,
  );
  return { onChange, onBarberCellsChange };
}

describe('PriceGridEditor barber rows (task 7.1)', { timeout: 10_000 }, () => {
  it('Scenario: Barber rows at B3 — one row each, Ko Aung holds 10,000, Ko Min shows the branch price', () => {
    barberEditor();
    expect(screen.getAllByRole('rowheader').map((th) => th.textContent)).toEqual([
      'Ko Aung',
      'Ko Min',
    ]);
    expect(price('Ko Aung').value).toBe('10,000');
    const min = price('Ko Min');
    expect(min.value).toBe('');
    expect(min.getAttribute('placeholder')).toBe('8,000 Ks');
    // The duration field is named by the barber and its unit (AD-A11Y-04); the default is the placeholder.
    expect(
      (screen.getByRole('textbox', { name: 'Ko Min min' }) as HTMLInputElement).placeholder,
    ).toBe('30');
  });

  it('shows the name in the Myanmar locale', () => {
    renderIntl(
      <ClockProvider now="2026-10-05T10:42:00+06:30">
        <FormatProvider locale="my" profile="app">
          <PriceGridEditor
            mode="simple"
            groups={[]}
            branches={GRID_BRANCHES}
            branchId="B3"
            location="shop"
            cells={[BRANCH_CELL]}
            barbers={BARBERS}
            defaultDurationMinutes={30}
            onChange={() => {}}
          />
        </FormatProvider>
      </ClockProvider>,
      { locale: 'my' },
    );
    expect(screen.getAllByRole('rowheader').map((th) => th.textContent)).toEqual([
      'ကိုအောင်',
      'ကိုမင်း',
    ]);
  });

  it('Scenario: Give Ko Min his own price — the typed 9,000 is reported through onBarberCellsChange', () => {
    const { onBarberCellsChange, onChange } = barberEditor();
    fireEvent.change(price('Ko Min'), { target: { value: '9000' } });
    const cells = onBarberCellsChange.mock.lastCall?.[0] as BarberPriceCell[];
    expect(
      cells.map((cell) => [
        cell.employeeId,
        cell.price_amount === null ? null : moneyToWire(cell.price_amount),
      ]),
    ).toEqual([
      ['E004', 10000],
      ['E005', 9000],
    ]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('reports a typed duration and a cleared price of an existing barber cell', () => {
    const { onBarberCellsChange } = barberEditor();
    fireEvent.change(screen.getByRole('textbox', { name: 'Ko Aung min' }), {
      target: { value: '45' },
    });
    expect((onBarberCellsChange.mock.lastCall?.[0] as BarberPriceCell[])[0]?.duration_minutes).toBe(
      45,
    );
    fireEvent.change(price('Ko Aung'), { target: { value: '' } });
    expect(
      (onBarberCellsChange.mock.lastCall?.[0] as BarberPriceCell[])[0]?.price_amount,
    ).toBeNull();
  });

  it('shows the placeholder "—" when the branch has no price', () => {
    barberEditor({ cells: [] });
    expect(price('Ko Min').getAttribute('placeholder')).toBe('—');
  });

  it('Scenario: No barber rows on the Home tab, on an option service, or without barbers', () => {
    barberEditor({ location: 'home' });
    expect(screen.queryAllByRole('rowheader')).toHaveLength(0);
  });

  it('Scenario: No barber rows on an option service', () => {
    barberEditor({ mode: 'options', groups: [COLOUR, LENGTH], cells: GRID_CELLS });
    expect(screen.getAllByRole('rowheader').map((th) => th.textContent)).toEqual([
      'Black',
      'Brown',
    ]);
  });

  it('read-only mode shows text, and only the barbers that have a price', () => {
    barberEditor({ readOnly: true });
    expect(document.querySelector('[data-slot="price-grid"] input')).toBeNull();
    expect(screen.getAllByRole('rowheader').map((th) => th.textContent)).toEqual(['Ko Aung']);
    expect(screen.getByText('10,000 Ks')).toBeDefined();
  });

  it('Scenario: Yesterday cannot be chosen — today (05/Oct/2026) is accepted, 04/Oct/2026 is not', () => {
    const onEffectiveFromChange = vi.fn();
    barberEditor({ onEffectiveFromChange });
    const field = screen.getByRole('textbox', { name: 'Change prices from' });
    fireEvent.change(field, { target: { value: '05/Oct/2026' } });
    fireEvent.blur(field);
    expect(onEffectiveFromChange).toHaveBeenLastCalledWith('2026-10-05');
    onEffectiveFromChange.mockClear();
    fireEvent.change(field, { target: { value: '04/Oct/2026' } });
    fireEvent.blur(field);
    expect(onEffectiveFromChange).not.toHaveBeenCalledWith('2026-10-04');
  });
});

describe(
  'PriceGridEditor cell selection (add-service-prices task 8.5)',
  { timeout: 10_000 },
  () => {
    it('a read-only cell is a button that reports its key; the branch cell has no employee', () => {
      const onCellSelect = vi.fn();
      barberEditor({ readOnly: true, onCellSelect });
      fireEvent.click(screen.getByText('8,000 Ks'));
      expect(onCellSelect).toHaveBeenLastCalledWith({ valueIds: [], employeeId: null });
      fireEvent.click(screen.getByText('10,000 Ks'));
      expect(onCellSelect).toHaveBeenLastCalledWith({ valueIds: [], employeeId: 'E004' });
    });

    it('an option cell reports its values in group order', () => {
      const onCellSelect = vi.fn();
      editor({ readOnly: true, onCellSelect });
      fireEvent.click(screen.getByText('25,000 Ks'));
      expect(onCellSelect).toHaveBeenLastCalledWith({
        valueIds: ['Black', 'Short'],
        employeeId: null,
      });
    });

    it('without the prop a read-only cell is plain text', () => {
      barberEditor({ readOnly: true });
      expect(document.querySelector('[data-slot="price-cell-button"]')).toBeNull();
    });
  },
);

describe('PriceGridEditor without tabs (add-service-prices task 8.3)', { timeout: 10_000 }, () => {
  it('leaves out the branch and Shop / Home tabs and keeps the grid', () => {
    barberEditor({ tabs: false, readOnly: true });
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    expect(screen.getByText('8,000 Ks')).toBeDefined();
  });
});

describe(
  'PriceGridEditor cell errors (add-service-prices task 9.3 · AD-FORM-02)',
  { timeout: 10_000 },
  () => {
    it('shows a server field error under its cell and under its barber row', () => {
      barberEditor({ cellErrors: { '': 'Too small', 'barber:E005': 'Not at this branch' } });
      const alerts = screen.getAllByRole('alert').map((node) => node.textContent);
      expect(alerts).toEqual(['Too small', 'Not at this branch']);
    });
  },
);
