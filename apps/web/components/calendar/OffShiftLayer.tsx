import { type Axis, type Span, offShiftSpans, rowsOf, timeLabel } from '../../lib/calendar/layout';

// The time outside an employee's shifts at the branch, hatched (AD-CAL-01 · design D8): `.bg-hatch` draws it
// from `--border`, so no colour lives here. An employee with no shift is hatched the whole day.

export function OffShiftLayer({
  axis,
  shiftSpans,
}: Readonly<{ axis: Axis; shiftSpans: readonly Span[] }>) {
  return offShiftSpans(shiftSpans, axis).map((span) => {
    const { row, rows } = rowsOf(span, axis);
    return (
      <div
        key={span.start}
        data-testid="off-shift"
        data-from={timeLabel(span.start)}
        data-to={timeLabel(span.end)}
        aria-hidden
        className="absolute inset-x-0 bg-hatch"
        style={{
          top: `calc(var(--calendar-row) * ${row})`,
          height: `calc(var(--calendar-row) * ${rows})`,
        }}
      />
    );
  });
}
