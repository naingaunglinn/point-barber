'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import { isLocale } from '@point/i18n';
import { type StockMovement, localized } from '@point/shared';
import { DataText, DateText, Drawer, ErrorState, Skeleton } from '@point/ui';

import { screenProblem } from '../../lib/pos/problem';
import { signedQuantityText } from '../../lib/stock/format';
import { useStockMovement } from '../../lib/stock/queries';
import { MovementReference } from './MovementReference';

// One movement in a drawer (spec "The Movements screen" · AD-STK-02 · AD-NAV-06 · design D14): addressable as
// `?drawer=movement:<id>`, read-only (the ledger is append-only — corrections are new movements). The row the
// list already holds shows at once; the movement is also read by id (P6.STK.04), so a notification link to a
// movement outside the loaded page opens too, and an unknown id shows the problem.

export interface MovementDrawerProps {
  readonly id: string;
  /** The row of the list, when it is on the loaded page. */
  readonly known: StockMovement | undefined;
  /** The branch's name; the list knows the branches of the user. */
  readonly branchName: (branchId: string) => string;
  readonly onClose: () => void;
}

export function MovementDrawer({ id, known, branchName, onClose }: MovementDrawerProps) {
  const t = useTranslations('stock.movements');
  const tType = useTranslations('status.movementType');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const read = useStockMovement(id);
  const movement = read.data ?? known;

  let body;
  if (movement !== undefined) {
    const facts: readonly (readonly [string, ReactNode])[] = [
      [t('column.date'), <DateText key="date" value={movement.occurred_at} mode="datetime" />],
      [
        t('drawer.product'),
        <DataText key="product">{localized(movement.product, 'name', locale)}</DataText>,
      ],
      [t('drawer.branch'), <DataText key="branch">{branchName(movement.branch_id)}</DataText>],
      [t('column.type'), tType(`${movement.movement_type}`)],
      [
        t('column.quantity'),
        <span key="quantity" className="tabular-nums font-semibold">
          {signedQuantityText(movement.quantity_delta)}
        </span>,
      ],
      [
        t('column.balance'),
        <span key="balance" className="tabular-nums" data-testid="movement-balance">
          {movement.balance_after}
        </span>,
      ],
      [t('column.by'), <DataText key="by">{movement.recorded_by.display_name}</DataText>],
      [t('column.reference'), <MovementReference key="reference" reference={movement.reference} />],
      [
        t('column.reason'),
        movement.adjustment_reason === null ? (
          '–'
        ) : (
          <DataText key="reason">{localized(movement.adjustment_reason, 'name', locale)}</DataText>
        ),
      ],
      [
        t('column.note'),
        movement.note === null ? '–' : <DataText key="note">{movement.note}</DataText>,
      ],
    ];
    body = (
      <dl className="grid gap-3" data-testid="movement-drawer">
        {facts.map(([label, value]) => (
          <div key={label} className="grid gap-0.5">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
      </dl>
    );
  } else if (read.isError) {
    const { code, request_id } = screenProblem(read.error);
    body = (
      <ErrorState
        problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
        onRetry={() => void read.refetch()}
      />
    );
  } else {
    body = <Skeleton shape="row" />;
  }

  return (
    <Drawer
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('drawer.title')}
      urlKey={`movement:${id}`}
    >
      {body}
    </Drawer>
  );
}
