import type { EligibilityMatrix, EligibilitySetItem } from '@point/shared';

// The edit state of the eligibility grid (add-service-eligibility design D6 · AD-SVC-03 · readings 9 and
// 10): the loaded matrix plus a dirty map keyed `employee_id:service_id` → the box values the person has
// set. Pure functions, so the rules are tested without a screen: Home is enabled only on a ticked cell and
// cleared on untick; the whole-row and whole-column controls only tick, never change Home; Save sends one
// item per cell whose value differs from the loaded one, `home_allowed` on every tick.

export interface CellState {
  readonly eligible: boolean;
  readonly home_allowed: boolean;
}

/** Only the cells that differ from the loaded matrix are kept. */
export type DirtyMap = ReadonlyMap<string, CellState>;

export const EMPTY_DIRTY: DirtyMap = new Map();

export const cellKey = (employeeId: string, serviceId: string): string =>
  `${employeeId}:${serviceId}`;

/** The cell as the server loaded it: ticked where the matrix has a cell for the pair. */
export function loadedCell(matrix: EligibilityMatrix, employeeId: string, serviceId: string) {
  const cell = matrix.cells.find(
    (entry) => entry.employee_id === employeeId && entry.service_id === serviceId,
  );
  return cell === undefined ? undefined : cell;
}

function loadedState(matrix: EligibilityMatrix, employeeId: string, serviceId: string): CellState {
  const cell = loadedCell(matrix, employeeId, serviceId);
  return { eligible: cell !== undefined, home_allowed: cell?.home_allowed ?? false };
}

/** What a box shows: the dirty value, else the loaded one. */
export function stateOf(
  matrix: EligibilityMatrix,
  dirty: DirtyMap,
  employeeId: string,
  serviceId: string,
): CellState {
  return dirty.get(cellKey(employeeId, serviceId)) ?? loadedState(matrix, employeeId, serviceId);
}

const same = (a: CellState, b: CellState): boolean =>
  a.eligible === b.eligible && a.home_allowed === b.home_allowed;

function withCell(
  matrix: EligibilityMatrix,
  dirty: DirtyMap,
  employeeId: string,
  serviceId: string,
  next: CellState,
): DirtyMap {
  const key = cellKey(employeeId, serviceId);
  const map = new Map(dirty);
  if (same(next, loadedState(matrix, employeeId, serviceId))) map.delete(key);
  else map.set(key, next);
  return map;
}

/** Ticks or unticks one cell; unticking clears Home (reading 9). */
export function setEligible(
  matrix: EligibilityMatrix,
  dirty: DirtyMap,
  employeeId: string,
  serviceId: string,
  eligible: boolean,
): DirtyMap {
  const current = stateOf(matrix, dirty, employeeId, serviceId);
  return withCell(matrix, dirty, employeeId, serviceId, {
    eligible,
    home_allowed: eligible ? current.home_allowed : false,
  });
}

/** Sets Home on a ticked cell; on an unticked cell nothing changes (the box is disabled there). */
export function setHome(
  matrix: EligibilityMatrix,
  dirty: DirtyMap,
  employeeId: string,
  serviceId: string,
  home: boolean,
): DirtyMap {
  const current = stateOf(matrix, dirty, employeeId, serviceId);
  if (!current.eligible) return dirty;
  return withCell(matrix, dirty, employeeId, serviceId, { eligible: true, home_allowed: home });
}

/** The whole-row control: ticks the unticked cells of the employee; Home is not changed (reading 10). */
export function tickRow(matrix: EligibilityMatrix, dirty: DirtyMap, employeeId: string): DirtyMap {
  return matrix.services.reduce(
    (map, service) =>
      stateOf(matrix, map, employeeId, service.service_id).eligible
        ? map
        : setEligible(matrix, map, employeeId, service.service_id, true),
    dirty,
  );
}

/** The whole-column control: ticks the unticked cells of the service. */
export function tickColumn(
  matrix: EligibilityMatrix,
  dirty: DirtyMap,
  serviceId: string,
): DirtyMap {
  return matrix.employees.reduce(
    (map, employee) =>
      stateOf(matrix, map, employee.employee_id, serviceId).eligible
        ? map
        : setEligible(matrix, map, employee.employee_id, serviceId, true),
    dirty,
  );
}

/** One item per dirty cell, in the grid's order; a tick carries `home_allowed`, an untick only `eligible: false`. */
export function itemsOf(matrix: EligibilityMatrix, dirty: DirtyMap): EligibilitySetItem[] {
  return matrix.employees.flatMap((employee) =>
    matrix.services.flatMap((service): EligibilitySetItem[] => {
      const state = dirty.get(cellKey(employee.employee_id, service.service_id));
      if (state === undefined) return [];
      return [
        state.eligible
          ? {
              employee_id: employee.employee_id,
              service_id: service.service_id,
              eligible: true,
              home_allowed: state.home_allowed,
            }
          : { employee_id: employee.employee_id, service_id: service.service_id, eligible: false },
      ];
    }),
  );
}
