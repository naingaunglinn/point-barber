'use client';

import { useEffect, useRef, useState } from 'react';

import { Button } from '@point/ui';

import type { SlotCell } from '../../lib/calendar/slot-cells';

// The free slots of one column (AD-CAL-04 · add-booking-calendar design D6 · D7): a slot the slot rules call
// `bookable` is a button that opens the create drawer; any other row says why it cannot be booked — as a `title`
// on hover and as a short line after a 500 ms press (touch). A caller who may not create here gets no layer at all
// (no affordance). The reasons come in as text: the screen translates them.

const LONG_PRESS_MS = 500;
const SHOWN_MS = 3_000;

export function SlotLayer({
  cells,
  label,
  reasonOf,
  onBook,
}: Readonly<{
  cells: readonly SlotCell[];
  /** The accessible name of a bookable slot: its time and the barber. */
  label: (cell: SlotCell) => string;
  /** The translated reason a slot cannot be booked. */
  reasonOf: (cell: SlotCell) => string;
  onBook: (cell: SlotCell) => void;
}>) {
  const [shown, setShown] = useState<number | null>(null);
  const press = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hide = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(
    () => () => {
      clearTimeout(press.current);
      clearTimeout(hide.current);
    },
    [],
  );
  const start = (row: number) => {
    clearTimeout(press.current);
    press.current = setTimeout(() => {
      setShown(row);
      clearTimeout(hide.current);
      hide.current = setTimeout(() => setShown(null), SHOWN_MS);
    }, LONG_PRESS_MS);
  };
  const cancel = () => clearTimeout(press.current);
  return (
    <>
      {cells.map((cell) => {
        const placement = {
          top: `calc(var(--calendar-row) * ${cell.row})`,
          height: 'var(--calendar-row)',
        };
        if (cell.state === 'bookable') {
          return (
            <Button
              key={cell.row}
              variant="ghost"
              data-testid="slot"
              data-state="bookable"
              data-starts-at={cell.startsAt}
              style={placement}
              className="absolute inset-x-0 min-h-0 rounded-none p-0 hover:bg-muted"
              onClick={() => onBook(cell)}
            >
              <span className="sr-only">{label(cell)}</span>
            </Button>
          );
        }
        const reason = reasonOf(cell);
        return (
          <div
            key={cell.row}
            data-testid="slot"
            data-state={cell.state}
            data-starts-at={cell.startsAt}
            title={reason}
            style={placement}
            className="absolute inset-x-0"
            onPointerDown={() => start(cell.row)}
            onPointerUp={cancel}
            onPointerLeave={cancel}
            onPointerCancel={cancel}
          >
            {shown === cell.row ? (
              <span
                role="status"
                data-testid="slot-reason"
                className="absolute start-1 top-0 z-20 rounded-sm border border-border bg-popover px-1 text-xs text-popover-foreground"
              >
                {reason}
              </span>
            ) : null}
          </div>
        );
      })}
    </>
  );
}
