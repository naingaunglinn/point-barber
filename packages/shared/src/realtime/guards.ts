// The no-amount rule of the realtime catalogue (API-RT-02 · ADR-008 action item 6 · CG-OBS-03): an event
// carries ids and status only. Created by add-receivables task 1.5 as add-realtime-gateway task 1.3
// defines it (the first merge creates it); the string-member check of that task comes with its change.

/** `amount`, `*_amount`, `price`, `*_price`, `balance`, `*_balance`, `tendered` and `change`. */
const MONEY_NAME = /(?:^|_)(?:amount|price|balance|tendered|change)$/;

/**
 * True for a **numeric** member whose name is money. A count (`total_rows`, `total`) and a string member
 * (`receipt_number`, `change: 'lines'`) are not money.
 */
export function moneyMember(name: string, value: unknown): boolean {
  return typeof value === 'number' && MONEY_NAME.test(name);
}
