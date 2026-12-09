'use client';

import { useTranslations } from 'next-intl';
import { useMemo } from 'react';

import type { PermissionDto } from '@point/shared';
import {
  type PermissionMatrixBox,
  type PermissionMatrixGroup,
  type PermissionMatrixRow,
  PermissionMatrix,
} from '@point/ui';

import {
  type MatrixBox,
  type MatrixGroup,
  type MatrixRow,
  buildMatrix,
  codesOfGroup,
  codesOfRow,
} from '../../lib/roles/matrix';

// The role editor's matrix (add-role-permission-matrix design D9 · AD-PERM-06 / 07): the catalogue of P1.PERM.01
// grouped by `buildMatrix`, the ticks held in a `Set<string>` by the editor. A label comes from the language file
// (`permission.<code>`, `permission.module.<module>`, `permission.group.<group>`); a code, module or group with no
// text shows its key — nothing is invented here (RM8). *Select all in row / group* ticks every box of the row / group,
// or clears them when all are ticked already.

export interface RoleMatrixProps {
  readonly permissions: readonly PermissionDto[];
  readonly selected: ReadonlySet<string>;
  readonly editable: boolean;
  readonly onChange: (next: ReadonlySet<string>) => void;
  /** The name of the table for assistive technology. */
  readonly caption: string;
  /** A badge on one row (the *Company admin* badge of the Roles row — spec "The badge follows the ticks"). */
  readonly badge?: { readonly module: string; readonly label: string; readonly testId: string };
}

/** Ticks `codes` when any is missing, else clears them. */
function toggled(selected: ReadonlySet<string>, codes: readonly string[]): Set<string> {
  const next = new Set(selected);
  const allSet = codes.every((code) => selected.has(code));
  for (const code of codes) {
    if (allSet) next.delete(code);
    else next.add(code);
  }
  return next;
}

export function RoleMatrix({
  permissions,
  selected,
  editable,
  onChange,
  caption,
  badge,
}: RoleMatrixProps) {
  const t = useTranslations();
  const model = useMemo(() => buildMatrix(permissions), [permissions]);
  const label = (key: string, fallback: string) => (t.has(key) ? t(key) : fallback);

  const boxOf = (row: MatrixRow, box: MatrixBox): PermissionMatrixBox => ({
    code: box.code,
    label: label(`permission.${box.code}`, box.code),
    checked: selected.has(box.code),
    ...(box.level === row.level ? {} : { ownLevel: box.level }),
  });
  const rowOf = (row: MatrixRow): PermissionMatrixRow => ({
    module: row.module,
    label: label(`permission.module.${row.module}`, row.module),
    level: row.level,
    ...(badge?.module === row.module
      ? { badge: { label: badge.label, testId: badge.testId } }
      : {}),
    cells: Object.fromEntries(
      Object.entries(row.cells).map(([action, box]) => [action, boxOf(row, box)]),
    ),
    special: row.special.map((box) => boxOf(row, box)),
  });
  const groups: PermissionMatrixGroup[] = model.map((group: MatrixGroup) => ({
    group: group.group,
    label: label(`permission.group.${group.group}`, group.group),
    rows: group.rows.map(rowOf),
  }));

  return (
    <PermissionMatrix
      caption={caption}
      groups={groups}
      editable={editable}
      onToggle={(code, checked) => {
        const next = new Set(selected);
        if (checked) next.add(code);
        else next.delete(code);
        onChange(next);
      }}
      onToggleRow={(module) => {
        const row = model.flatMap((group) => group.rows).find((entry) => entry.module === module);
        if (row !== undefined) onChange(toggled(selected, codesOfRow(row)));
      }}
      onToggleGroup={(name) => {
        const group = model.find((entry) => entry.group === name);
        if (group !== undefined) onChange(toggled(selected, codesOfGroup(group)));
      }}
    />
  );
}
