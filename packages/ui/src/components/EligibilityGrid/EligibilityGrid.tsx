'use client';

import { useTranslations } from 'next-intl';

import { type BusinessDate, formatDate } from '@point/shared';

import { Checkbox } from '../../primitives/checkbox';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../primitives/table';
import { useFormat } from '../../providers/format';
import { Button } from '../Button/Button';
import { DataText } from '../DataText/DataText';
import { EmployeeChip } from '../EmployeeChip/EmployeeChip';

// The eligibility matrix of one branch (AD-SVC-03 · AD-CMP-04 · AD-CMP-07 · D-EMP-05 · add-service-
// eligibility design D6): employees as rows, services as columns, an Eligible box and a Home box in each
// cell, the dates of a ticked cell under them. The header row and the first column stay in view while the
// grid scrolls inside its card (AD-LAY-06 — the page never scrolls sideways). The boxes are checkboxes —
// part of a form saved later (AD-CMP-04). Editable: Home is enabled only on a ticked cell, and a whole-row
// and a whole-column control tick the unticked boxes. Read-only: the same grid with disabled boxes and
// neither control. The component keeps no state: the screen owns the dirty map and passes each cell.

export interface EligibilityGridCell {
  readonly eligible: boolean;
  readonly home: boolean;
  /** `effective_from` / `effective_to` of the ticked cell as stored; null when not ticked or open. */
  readonly from: BusinessDate | null;
  readonly until: BusinessDate | null;
  /** The cell differs from what is stored — marked for the person who ticked it. */
  readonly changed: boolean;
}

export interface EligibilityGridProps {
  readonly employees: readonly { readonly id: string; readonly name: string }[];
  readonly services: readonly { readonly id: string; readonly name: string }[];
  readonly cellOf: (employeeId: string, serviceId: string) => EligibilityGridCell;
  /** False: read-only — disabled boxes, no row or column control. */
  readonly editable: boolean;
  readonly onEligible: (employeeId: string, serviceId: string, eligible: boolean) => void;
  readonly onHome: (employeeId: string, serviceId: string, home: boolean) => void;
  readonly onTickRow: (employeeId: string) => void;
  readonly onTickColumn: (serviceId: string) => void;
}

const STICKY_FIRST = 'sticky left-0 z-10 bg-background';

export function EligibilityGrid({
  employees,
  services,
  cellOf,
  editable,
  onEligible,
  onHome,
  onTickRow,
  onTickColumn,
}: EligibilityGridProps) {
  const t = useTranslations('eligibility.grid');
  const { locale } = useFormat('EligibilityGrid');
  const date = (value: BusinessDate) => formatDate(value, { locale });

  return (
    <div
      data-slot="eligibility-grid"
      className="min-w-0 max-w-full rounded-lg border border-border"
    >
      <Table aria-label={t('label')}>
        <TableHeader className="sticky top-0 z-20 bg-background">
          <TableRow>
            <TableHead scope="col" className={`${STICKY_FIRST} min-w-40`}>
              {t('employee')}
            </TableHead>
            {services.map((service) => (
              <TableHead key={service.id} scope="col" className="min-w-36 align-top">
                <div className="flex flex-col items-start gap-1 py-1">
                  <DataText>{service.name}</DataText>
                  {editable ? (
                    <Button
                      variant="ghost"
                      onClick={() => onTickColumn(service.id)}
                      aria-label={t('tickColumn', { service: service.name })}
                      data-testid={`tick-column-${service.id}`}
                    >
                      {t('tickAll')}
                    </Button>
                  ) : null}
                </div>
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {employees.map((employee) => (
            <TableRow key={employee.id}>
              <TableHead scope="row" className={`${STICKY_FIRST} align-top`}>
                <div className="flex flex-col items-start gap-1 py-1">
                  <EmployeeChip name={employee.name} />
                  {editable ? (
                    <Button
                      variant="ghost"
                      onClick={() => onTickRow(employee.id)}
                      aria-label={t('tickRow', { employee: employee.name })}
                      data-testid={`tick-row-${employee.id}`}
                    >
                      {t('tickAll')}
                    </Button>
                  ) : null}
                </div>
              </TableHead>
              {services.map((service) => {
                const cell = cellOf(employee.id, service.id);
                return (
                  <TableCell
                    key={service.id}
                    className={cell.changed ? 'bg-muted align-top' : 'align-top'}
                    data-testid={`cell-${employee.id}-${service.id}`}
                  >
                    <div className="flex flex-col gap-2 py-1">
                      <label className="flex min-h-11 items-center gap-2">
                        <Checkbox
                          checked={cell.eligible}
                          disabled={!editable}
                          onCheckedChange={(next) =>
                            onEligible(employee.id, service.id, next === true)
                          }
                          aria-label={t('cell', { employee: employee.name, service: service.name })}
                          data-testid={`eligible-${employee.id}-${service.id}`}
                        />
                        <span>{t('eligible')}</span>
                      </label>
                      <label className="flex min-h-11 items-center gap-2">
                        <Checkbox
                          checked={cell.home}
                          disabled={!editable || !cell.eligible}
                          onCheckedChange={(next) => onHome(employee.id, service.id, next === true)}
                          aria-label={t('cellHome', {
                            employee: employee.name,
                            service: service.name,
                          })}
                          data-testid={`home-${employee.id}-${service.id}`}
                        />
                        <span>{t('home')}</span>
                      </label>
                      {cell.eligible && cell.from !== null ? (
                        <p className="font-numeric text-xs text-muted-foreground">
                          {t('fromDate', { date: date(cell.from) })}
                          {cell.until === null ? null : (
                            <>
                              <br />
                              {t('untilDate', { date: date(cell.until) })}
                            </>
                          )}
                        </p>
                      ) : null}
                    </div>
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
