import { type BusinessDate, plusDays } from '@point/shared';

/** Every Myanmar calendar date `from … to`, both inclusive, in order; none when `to` is before `from`. */
export function businessDaysBetween(from: BusinessDate, to: BusinessDate): BusinessDate[] {
  const days: BusinessDate[] = [];
  for (let day = from; day <= to; day = plusDays(day, 1)) days.push(day);
  return days;
}
