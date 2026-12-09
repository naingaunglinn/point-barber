import type { Locale } from '@point/i18n';
import {
  localized,
  moneyFromWire,
  moneyToWire,
  sumMoney,
  type PublicBookingOptionsDto,
} from '@point/shared';

import type {
  BookingSummaryModel,
  SummaryLine,
} from '../../../components/site/booking/BookingSummary';
import { figuresOf } from './catalogue';
import type { BookingSelection } from './url-state';

// The summary column from the choices and the options answer (FE-BK-13 · FE-BK-15): the chosen services in the order
// added with their price and duration, the total duration, the transport fee at home and the sum. Until the quote of
// the review step (P3.PUB.05) this is the list price of each service or option cell; a barber's own price is applied
// there. Whole MMK (D-PLT-04).
export function summaryModel({
  locale,
  selection,
  options,
  branchName,
}: Readonly<{
  locale: Locale;
  selection: BookingSelection;
  options: PublicBookingOptionsDto | undefined;
  branchName: string | null;
}>): BookingSummaryModel {
  const lines: SummaryLine[] = [];
  if (options !== undefined) {
    selection.services.forEach((id, index) => {
      const service = options.services.find((candidate) => candidate.id === id);
      if (service === undefined) return;
      const cellId = selection.options[index] ?? null;
      const figures = figuresOf(service, cellId, locale);
      if (figures === null) return;
      lines.push({
        id,
        name: localized(service, 'name', locale),
        ...(figures.detail === undefined ? {} : { detail: figures.detail }),
        durationMinutes: figures.durationMinutes,
        priceAmount: figures.priceAmount,
      });
    });
  }
  const transport = selection.location === 'home' ? (options?.transport_fee_amount ?? null) : null;
  const barber = options?.barbers.find((candidate) => candidate.id === selection.barber);
  return {
    branchName,
    lines,
    barberName: barber === undefined ? null : localized(barber, 'name', locale),
    whenText: null,
    transportFeeAmount: transport,
    totalAmount: moneyToWire(
      sumMoney([
        ...lines.map((line) => moneyFromWire(line.priceAmount)),
        moneyFromWire(transport ?? 0),
      ]),
    ),
    durationMinutes: lines.reduce((sum, line) => sum + line.durationMinutes, 0),
  };
}
