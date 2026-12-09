import { DataText } from '@point/ui';

import { type Axis, rowsOf } from '../../lib/calendar/layout';
import type { Span } from '../../lib/calendar/layout';

// The branch of each shift in the Barber view (AD-CAL-03 · AD-CAL-06): a small label at the top of the shift,
// where the employee works at that branch. It sits under the blocks and takes no tap.

export function ShiftLabels({
  axis,
  labels,
}: Readonly<{ axis: Axis; labels: readonly { readonly span: Span; readonly label: string }[] }>) {
  return labels.map(({ span, label }) => {
    const { row } = rowsOf(span, axis);
    return (
      <span
        key={`${span.start}-${label}`}
        data-testid="shift-label"
        className="pointer-events-none absolute start-1 z-0 rounded-sm bg-muted px-1 text-xs text-muted-foreground"
        style={{ top: `calc(var(--calendar-row) * ${row})` }}
      >
        <DataText>{label}</DataText>
      </span>
    );
  });
}
