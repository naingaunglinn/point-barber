import { describe, expect, it } from 'vitest';

import { eligibilityMatrixSchema } from '@point/shared';

import { ELIGIBILITY_MATRIX_B3 } from '../../test/eligibility-fixtures';
import {
  EMPTY_DIRTY,
  itemsOf,
  setEligible,
  setHome,
  stateOf,
  tickColumn,
  tickRow,
} from './grid-state';

// add-service-eligibility task 4.4 — the dirty map of AD-SVC-03 (design D6 · readings 9 and 10), on the B3
// matrix of 05/Oct/2026: Ko Aung and Ko Min ticked for the three services from 01/Sep/2026, Ma Thida
// (INVITED) with no cell.
const M = eligibilityMatrixSchema.parse(ELIGIBILITY_MATRIX_B3);
const idAt = (list: readonly string[], index: number): string => {
  const id = list[index];
  if (id === undefined) throw new Error(`no id at ${index}`);
  return id;
};
const employeeIds = M.employees.map((employee) => employee.employee_id);
const serviceIds = M.services.map((service) => service.service_id);
const KYAW_ZIN = idAt(employeeIds, 0);
const HNIN = idAt(employeeIds, 1);
const AUNG = idAt(employeeIds, 2);
const MIN = idAt(employeeIds, 3);
const THIDA = idAt(employeeIds, 4);
const HAIRCUT = idAt(serviceIds, 0);
const SHAVE = idAt(serviceIds, 1);
const WASH = idAt(serviceIds, 2);

describe('stateOf', () => {
  it('reads the loaded cells: Ko Aung × Haircut ticked, Ma Thida × Haircut not', () => {
    expect(stateOf(M, EMPTY_DIRTY, AUNG, HAIRCUT)).toStrictEqual({
      eligible: true,
      home_allowed: false,
    });
    expect(stateOf(M, EMPTY_DIRTY, THIDA, HAIRCUT)).toStrictEqual({
      eligible: false,
      home_allowed: false,
    });
  });
});

describe('setEligible and setHome', () => {
  it('Scenario: Ma Hnin sets up Ma Thida — two ticks and a Home on the first', () => {
    let dirty = setEligible(M, EMPTY_DIRTY, THIDA, HAIRCUT, true);
    dirty = setHome(M, dirty, THIDA, HAIRCUT, true);
    dirty = setEligible(M, dirty, THIDA, SHAVE, true);
    expect(itemsOf(M, dirty)).toStrictEqual([
      { employee_id: THIDA, service_id: HAIRCUT, eligible: true, home_allowed: true },
      { employee_id: THIDA, service_id: SHAVE, eligible: true, home_allowed: false },
    ]);
  });

  it('keeps Home disabled on an unticked cell: setHome changes nothing there', () => {
    expect(setHome(M, EMPTY_DIRTY, THIDA, HAIRCUT, true)).toBe(EMPTY_DIRTY);
  });

  it('clears Home when a cell is unticked, and sends only `eligible: false`', () => {
    let dirty = setHome(M, EMPTY_DIRTY, AUNG, HAIRCUT, true);
    expect(stateOf(M, dirty, AUNG, HAIRCUT)).toStrictEqual({ eligible: true, home_allowed: true });
    dirty = setEligible(M, dirty, AUNG, HAIRCUT, false);
    expect(stateOf(M, dirty, AUNG, HAIRCUT)).toStrictEqual({
      eligible: false,
      home_allowed: false,
    });
    expect(itemsOf(M, dirty)).toStrictEqual([
      { employee_id: AUNG, service_id: HAIRCUT, eligible: false },
    ]);
  });

  it('drops a cell from the map when it is set back to the loaded value', () => {
    const ticked = setEligible(M, EMPTY_DIRTY, THIDA, HAIRCUT, true);
    expect(setEligible(M, ticked, THIDA, HAIRCUT, false).size).toBe(0);
    const home = setHome(M, EMPTY_DIRTY, AUNG, SHAVE, true);
    expect(setHome(M, home, AUNG, SHAVE, false).size).toBe(0);
  });

  it('an untick followed by a tick of a loaded cell is clean again, with its loaded Home', () => {
    const off = setEligible(M, EMPTY_DIRTY, MIN, WASH, false);
    expect(setEligible(M, off, MIN, WASH, true).size).toBe(0);
  });

  it('sends a Home change of a loaded cell as a tick with home_allowed', () => {
    expect(itemsOf(M, setHome(M, EMPTY_DIRTY, MIN, HAIRCUT, true))).toStrictEqual([
      { employee_id: MIN, service_id: HAIRCUT, eligible: true, home_allowed: true },
    ]);
  });

  it('sends nothing when nothing changed', () => {
    expect(itemsOf(M, EMPTY_DIRTY)).toStrictEqual([]);
  });
});

describe('tickRow and tickColumn (reading 10)', () => {
  it('Scenario: A whole column is three items — the unticked cells of Hair wash', () => {
    const dirty = tickColumn(M, EMPTY_DIRTY, WASH);
    expect(itemsOf(M, dirty).map((item) => item.employee_id)).toStrictEqual([
      KYAW_ZIN,
      HNIN,
      THIDA,
    ]);
    expect(itemsOf(M, dirty).every((item) => item.eligible && item.home_allowed === false)).toBe(
      true,
    );
  });

  it('ticks only the unticked cells of a row and leaves Home as it is', () => {
    const home = setHome(M, EMPTY_DIRTY, AUNG, HAIRCUT, true);
    expect(tickRow(M, home, AUNG)).toBe(home);
    const dirty = tickRow(M, EMPTY_DIRTY, THIDA);
    expect(itemsOf(M, dirty)).toHaveLength(3);
    expect(
      stateOf(M, tickRow(M, setHome(M, dirty, THIDA, SHAVE, true), THIDA), THIDA, SHAVE)
        .home_allowed,
    ).toBe(true);
  });

  it('does not untick: a row with every cell ticked is unchanged', () => {
    expect(tickRow(M, EMPTY_DIRTY, MIN)).toStrictEqual(EMPTY_DIRTY);
  });
});
