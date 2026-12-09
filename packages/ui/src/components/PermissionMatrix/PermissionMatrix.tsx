'use client';

import { useTranslations } from 'next-intl';
import { useId } from 'react';

import { Checkbox } from '../../primitives/checkbox';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../primitives/table';
import { Button } from '../Button/Button';
import { DataText } from '../DataText/DataText';

// The permission matrix of the role editor (AD-PERM-06 · AD-PERM-07 · ADR-011 #8 · add-role-permission-matrix
// design D9 · AD-LAY-06): modules grouped by menu group as rows, View / Create / Update / Delete as columns, the
// special actions of a module in the last column. Each row shows its level tag (Branch · Company · Company + branch ·
// Shared · Private); a private box beside others carries its own *Private* tag and the hint that a branch-scope
// grant gives no access, and a box whose row is company master carries the company hint. The component keeps no
// state: the screen owns the set of ticked codes and passes every label as text (a missing language key is the
// screen's fallback — the code itself). Read-only: the same matrix with disabled boxes and no *Select all*.

export type MatrixLevel = 'company' | 'branch' | 'mixed' | 'shared' | 'private';
export type MatrixColumn = 'view' | 'create' | 'update' | 'delete';
const COLUMNS: readonly MatrixColumn[] = ['view', 'create', 'update', 'delete'];

export interface PermissionMatrixBox {
  readonly code: string;
  /** The text beside the box (the label of the code, or the code itself). */
  readonly label: string;
  readonly checked: boolean;
  /** Set on a box whose level differs from its row's tag: the box shows its own tag. */
  readonly ownLevel?: MatrixLevel;
}

export interface PermissionMatrixRow {
  readonly module: string;
  readonly label: string;
  readonly level: MatrixLevel;
  /** A badge beside the label (the *Company admin* badge of the Roles row); `testId` is set on it. */
  readonly badge?: { readonly label: string; readonly testId: string };
  readonly cells: Partial<Record<MatrixColumn, PermissionMatrixBox>>;
  readonly special: readonly PermissionMatrixBox[];
}

export interface PermissionMatrixGroup {
  readonly group: string;
  readonly label: string;
  readonly rows: readonly PermissionMatrixRow[];
}

export interface PermissionMatrixProps {
  /** The name of the table for assistive technology (the screen's title). */
  readonly caption: string;
  readonly groups: readonly PermissionMatrixGroup[];
  /** False: read-only — disabled boxes, no *Select all*. */
  readonly editable: boolean;
  readonly onToggle: (code: string, checked: boolean) => void;
  readonly onToggleRow: (module: string) => void;
  readonly onToggleGroup: (group: string) => void;
}

const STICKY_FIRST = 'sticky left-0 z-10 bg-background';

/** The hint under a level tag: only the two levels that change what a branch-scope grant gives. */
function hintKey(level: MatrixLevel): 'company' | 'private' | null {
  if (level === 'company') return 'company';
  if (level === 'private') return 'private';
  return null;
}

export function PermissionMatrix({
  caption,
  groups,
  editable,
  onToggle,
  onToggleRow,
  onToggleGroup,
}: PermissionMatrixProps) {
  const t = useTranslations('roles.matrix');
  const id = useId();

  const box = (cell: PermissionMatrixBox) => {
    const hint = cell.ownLevel === undefined ? null : hintKey(cell.ownLevel);
    return (
      <div className="flex min-w-0 flex-col gap-0.5">
        <label className="flex min-h-11 items-center gap-2">
          <Checkbox
            checked={cell.checked}
            disabled={!editable}
            onCheckedChange={(next) => onToggle(cell.code, next === true)}
            aria-label={cell.label}
            data-testid={`matrix-cell-${cell.code}`}
          />
          <DataText>{cell.label}</DataText>
          {cell.ownLevel === undefined ? null : (
            <span className="rounded-sm border border-border px-1 text-xs text-muted-foreground">
              {t(`level.${cell.ownLevel}`)}
            </span>
          )}
        </label>
        {hint === null ? null : (
          <p className="ps-8 text-xs text-muted-foreground">{t(`hint.${hint}`)}</p>
        )}
      </div>
    );
  };

  return (
    <div
      data-slot="permission-matrix"
      data-testid="role-matrix"
      className="min-w-0 max-w-full rounded-lg border border-border"
    >
      <Table aria-label={caption}>
        <TableHeader className="sticky top-0 z-20 bg-background">
          <TableRow>
            <TableHead scope="col" className={`${STICKY_FIRST} min-w-40`}>
              <span className="sr-only">{caption}</span>
            </TableHead>
            {COLUMNS.map((column) => (
              <TableHead key={column} scope="col" className="min-w-28">
                {t(`column.${column}`)}
              </TableHead>
            ))}
            <TableHead scope="col" className="min-w-56">
              {t('special')}
            </TableHead>
          </TableRow>
        </TableHeader>
        {groups.map((group) => (
          <TableBody key={group.group} data-testid={`matrix-group-${group.group}`}>
            <TableRow className="bg-muted">
              <TableCell colSpan={6} className="py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span id={`${id}-group-${group.group}`} className="font-semibold">
                    {group.label}
                  </span>
                  {editable ? (
                    <Button
                      variant="ghost"
                      onClick={() => onToggleGroup(group.group)}
                      aria-describedby={`${id}-group-${group.group}`}
                      data-testid={`matrix-group-all-${group.group}`}
                    >
                      {t('selectGroup')}
                    </Button>
                  ) : null}
                </div>
              </TableCell>
            </TableRow>
            {group.rows.map((row) => (
              <TableRow key={row.module} data-testid={`matrix-row-${row.module}`}>
                <TableHead scope="row" className={`${STICKY_FIRST} align-top`}>
                  <div className="flex flex-col items-start gap-1 py-1">
                    <span id={`${id}-row-${row.module}`}>
                      <DataText>{row.label}</DataText>
                    </span>
                    <span className="rounded-sm border border-border px-1 text-xs font-normal text-muted-foreground">
                      {t(`level.${row.level}`)}
                    </span>
                    {row.badge === undefined ? null : (
                      <span
                        className="rounded-sm border border-border px-1 text-xs font-normal text-muted-foreground"
                        data-testid={row.badge.testId}
                      >
                        {row.badge.label}
                      </span>
                    )}
                    {editable ? (
                      <Button
                        variant="ghost"
                        onClick={() => onToggleRow(row.module)}
                        aria-describedby={`${id}-row-${row.module}`}
                        data-testid={`matrix-row-all-${row.module}`}
                      >
                        {t('selectRow')}
                      </Button>
                    ) : null}
                  </div>
                </TableHead>
                {COLUMNS.map((column) => {
                  const cell = row.cells[column];
                  return (
                    <TableCell key={column} className="align-top">
                      {cell === undefined ? null : box(cell)}
                    </TableCell>
                  );
                })}
                <TableCell className="align-top">
                  <div className="flex flex-col">
                    {row.special.map((cell) => (
                      <div key={cell.code}>{box(cell)}</div>
                    ))}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        ))}
      </Table>
    </div>
  );
}
