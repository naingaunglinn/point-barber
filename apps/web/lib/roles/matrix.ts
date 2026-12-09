import {
  type PermissionDto,
  type PermissionGroup,
  PERMISSION_GROUPS,
  groupOf,
} from '@point/shared';

// The matrix model of the role editor (add-role-permission-matrix design D9 · AD-PERM-06 / 07 · ADR-011 #8): a pure
// function from the catalogue of `GET /v1/permissions` to groups → rows → boxes. A row is a module: its View /
// Create / Update / Delete boxes are cells, every other code of the module (and any `special` one) is listed after
// them. The row tag is the common level of the row's non-private codes (`mixed` counts as both, so differing
// levels give *Company + branch*); a row of private codes only is *Private*; a private code beside others has its
// own *Private* tag and never changes the row tag.

export const CRUD_ACTIONS = ['view', 'create', 'update', 'delete'] as const;
export type CrudAction = (typeof CRUD_ACTIONS)[number];

/** One box. */
export interface MatrixBox {
  readonly code: string;
  readonly level: PermissionDto['level'];
}

export interface MatrixRow {
  readonly module: string;
  readonly cells: Partial<Record<CrudAction, MatrixBox>>;
  readonly special: readonly MatrixBox[];
  /** The tag of the row: `mixed` is shown as *Company + branch*. */
  readonly level: PermissionDto['level'];
}

export interface MatrixGroup {
  readonly group: PermissionGroup;
  readonly rows: readonly MatrixRow[];
}

const isCrudAction = (action: string): action is CrudAction =>
  CRUD_ACTIONS.some((known) => known === action);

/** The tag of a row from the levels of its non-private codes; all private → `private`. */
function rowLevel(boxes: readonly MatrixBox[]): PermissionDto['level'] {
  const open = boxes.filter((box) => box.level !== 'private');
  const [first] = open;
  if (first === undefined) return 'private';
  const same = open.every((box) => box.level === first.level);
  return same ? first.level : 'mixed';
}

/** The matrix of the catalogue, groups in menu order and rows in the order the catalogue lists the modules. */
export function buildMatrix(permissions: readonly PermissionDto[]): MatrixGroup[] {
  const modules = new Map<string, PermissionDto[]>();
  for (const permission of permissions) {
    modules.set(permission.module, [...(modules.get(permission.module) ?? []), permission]);
  }
  const rows = [...modules.entries()].map(([module, entries]): MatrixRow => {
    const cells: Partial<Record<CrudAction, MatrixBox>> = {};
    const special: MatrixBox[] = [];
    for (const entry of entries) {
      const box = { code: entry.code, level: entry.level };
      if (entry.kind === 'crud' && isCrudAction(entry.action)) cells[entry.action] = box;
      else special.push(box);
    }
    const ordered: Partial<Record<CrudAction, MatrixBox>> = {};
    for (const action of CRUD_ACTIONS) {
      const cell = cells[action];
      if (cell !== undefined) ordered[action] = cell;
    }
    return {
      module,
      cells: ordered,
      special,
      level: rowLevel([...Object.values(ordered), ...special]),
    };
  });
  return PERMISSION_GROUPS.flatMap((group) => {
    const inGroup = rows.filter((row) => groupOf(row.module) === group);
    return inGroup.length === 0 ? [] : [{ group, rows: inGroup }];
  });
}

/** Every code of a row, cells first. */
export function codesOfRow(row: MatrixRow): string[] {
  return [...Object.values(row.cells), ...row.special].map((box) => box.code);
}

/** Every code of a group. */
export function codesOfGroup(group: MatrixGroup): string[] {
  return group.rows.flatMap(codesOfRow);
}
