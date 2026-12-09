import { type Axis, rowsOf, timeLabel } from '../../lib/calendar/layout';

// The current-time line (AD-CAL-01 · AD-VIS-04 · reading 7): `--destructive`, 2 px, drawn only on today's date,
// at the current Myanmar minute — the screen moves it each minute with the clock of `useNow`.

export function NowLine({ axis, minute }: Readonly<{ axis: Axis; minute: number }>) {
  if (minute < axis.start || minute > axis.end) return null;
  return (
    <div
      data-testid="now-line"
      data-time={timeLabel(minute)}
      aria-hidden
      className="pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-destructive"
      style={{
        top: `calc(var(--calendar-row) * ${rowsOf({ start: minute, end: minute }, axis).row})`,
      }}
    />
  );
}
